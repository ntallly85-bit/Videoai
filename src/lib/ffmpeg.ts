/**
 * ffmpeg.ts — single, typed ffmpeg runner for the whole codebase.
 *
 * Every ffmpeg invocation should go through here so we have:
 *  - one canonical way to resolve the bundled ffmpeg-static binary
 *    (no more `spawn('ffmpeg')` that silently relies on PATH),
 *  - consistent timeouts + SIGKILL-on-stall,
 *  - structured errors instead of swallowed failures,
 *  - a real run probe for tests (ffmpegCanRun).
 *
 * Prior to this, the codebase had 6+ divergent runner implementations
 * (spawn vs execFileSync vs execSync, some using PATH 'ffmpeg', some the
 * resolved binary) with inconsistent timeout/error handling.
 */
import { spawn, execFileSync } from 'child_process';
import * as fs from 'fs';

let cachedPath: string | null = null;

export function __resetFfmpegPathForTests(): void {
    cachedPath = null;
}

/** Resolve the bundled ffmpeg-static binary (cached). Throws if missing. */
export function ffmpegPath(): string {
    if (cachedPath) return cachedPath;
    // Termux-aware: prefer FFMPEG_BIN env, then system paths, then bundled.
    const envBin = process.env.FFMPEG_BIN;
    if (envBin && fs.existsSync(envBin)) {
        cachedPath = envBin;
        return cachedPath;
    }
    const systemCandidates: string[] = [];
    if (process.env.PREFIX) systemCandidates.push(process.env.PREFIX + '/bin/ffmpeg');
    systemCandidates.push('/data/data/com.termux/files/usr/bin/ffmpeg');
    systemCandidates.push('/usr/local/bin/ffmpeg');
    systemCandidates.push('/usr/bin/ffmpeg');
    for (const c of systemCandidates) {
        try {
            if (fs.existsSync(c)) {
                cachedPath = c;
                return cachedPath;
            }
        } catch {
            /* ignore */
        }
    }
    // Fallback: bundled ffmpeg-static (desktop environments).
    const resolved = require('ffmpeg-static') as string | undefined;
    if (!resolved || !fs.existsSync(resolved)) {
        throw new Error('ffmpeg binary not found (set FFMPEG_BIN or install ffmpeg)');
    }
    cachedPath = resolved;
    return cachedPath;
}

export interface RunFfmpegOptions {
    /** Hard timeout in ms (default 30s). Stall = no exit within this window. */
    timeoutMs?: number;
    /** Capture stdout as a Buffer (for frame extraction) instead of discarding. */
    captureStdout?: boolean;
    /** Extra env for the child (merged over process.env). */
    env?: NodeJS.ProcessEnv;
    /** Abort the invocation; rejection waits until the child has closed. */
    signal?: AbortSignal;
}

export class FfmpegError extends Error {
    constructor(
        message: string,
        public readonly args: string[],
        public readonly code: number | null,
    ) {
        super(message);
        this.name = 'FfmpegError';
    }
}

/**
 * Async ffmpeg run with timeout + SIGKILL-on-stall. Resolves with the
 * process exit code and captured stdout (if requested). Rejects with
 * FfmpegError on non-zero exit or spawn failure — callers decide whether
 * a non-zero exit is fatal (most should surface it, not swallow it).
 */
// Kept injectable so lifecycle behavior can be tested without running FFmpeg.
let spawnForRun: typeof spawn = spawn;
export function __setFfmpegSpawnForTests(value?: typeof spawn): void {
    spawnForRun = value ?? spawn;
}

export function runFfmpeg(args: string[], opts: RunFfmpegOptions = {}): Promise<{ code: number; stdout: Buffer }> {
    const bin = ffmpegPath();
    const timeoutMs = opts.timeoutMs ?? Number(process.env.AGENTIC_FFMPEG_TIMEOUT_MS || 30000);
    return new Promise((resolve, reject) => {
        let child: ReturnType<typeof spawn>;
        try {
            child = spawnForRun(bin, args, {
                stdio: opts.captureStdout ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'ignore', 'pipe'],
                env: opts.env ?? process.env,
            } as any);
        } catch (err) {
            reject(new FfmpegError(`spawn failed: ${(err as Error).message}`, args, null));
            return;
        }
        const chunks: Buffer[] = [];
        if (opts.captureStdout) child.stdout?.on('data', (d: Buffer) => chunks.push(d));
        let stderr = '';
        child.stderr?.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
        let settled = false;
        let terminationError: FfmpegError | undefined;
        let spawnError: Error | undefined;
        let graceTimer: ReturnType<typeof setTimeout> | undefined;
        const timer = setTimeout(() => terminate(new FfmpegError(`timed out after ${timeoutMs}ms`, args, null)), timeoutMs);
        const cleanup = () => {
            clearTimeout(timer);
            if (graceTimer) clearTimeout(graceTimer);
            opts.signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = () => terminate(new FfmpegError('aborted', args, null));
        const terminate = (error: FfmpegError) => {
            if (terminationError || settled) return;
            terminationError = error;
            if (process.platform === 'win32' && child.pid) {
                try {
                    const killer = spawnForRun('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
                    killer.on('error', () => { try { child.kill('SIGTERM'); } catch { /* ignore */ } });
                } catch { try { child.kill('SIGTERM'); } catch { /* ignore */ } }
                // taskkill is best effort; still use a bounded fallback and wait for child close.
                graceTimer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 1000);
            } else {
                try { child.kill('SIGTERM'); } catch { /* ignore */ }
                graceTimer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 1000);
            }
        };
        child.on('error', (err) => { spawnError = err; });
        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (terminationError) reject(terminationError);
            else if (spawnError) reject(new FfmpegError(`spawn error: ${spawnError.message}`, args, null));
            else if (code === 0) {
                resolve({ code: 0, stdout: Buffer.concat(chunks) });
            } else {
                reject(new FfmpegError(`exit ${code}: ${stderr.slice(0, 400)}`, args, code));
            }
        });
        if (opts.signal?.aborted) onAbort();
        else opts.signal?.addEventListener('abort', onAbort, { once: true });
    });
}

/**
 * Synchronous ffmpeg run (for callers that are already in a sync context,
 * e.g. test setup or legacy render helpers). Uses the resolved binary.
 */
export function runFfmpegSync(args: string[], opts: { timeoutMs?: number } = {}): string | Buffer {
    const bin = ffmpegPath();
    return execFileSync(bin, args, {
        timeout: opts.timeoutMs ?? Number(process.env.AGENTIC_FFMPEG_TIMEOUT_MS || 30000),
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 1024 * 1024 * 256,
    } as any);
}

/**
 * Real runtime probe used by tests: actually executes ffmpeg and returns
 * whether it ran (not just whether the binary exists). Avoids the
 * `-filters`-name false-positive where a filter is listed but can't run
 * (e.g. missing fontconfig for drawtext).
 */
export function ffmpegCanRun(): boolean {
    try {
        runFfmpegSync(['-version']);
        return true;
    } catch {
        return false;
    }
}
