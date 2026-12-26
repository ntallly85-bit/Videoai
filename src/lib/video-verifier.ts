import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';

let spawnProbe: typeof spawn = spawn;
export function __setVideoVerifierSpawnForTests(value?: typeof spawn): void {
    spawnProbe = value ?? spawn;
}

export interface VerifiedVideoMetadata {
    durationSeconds: number;
    width: number;
    height: number;
    hasAudio: boolean;
    videoCodec: string | null;
}

export type VideoProbeRunner = (filePath: string, signal?: AbortSignal) => Promise<string>;

export function resolveFfprobeBinary(): string {
    const configured = process.env.FFPROBE_BIN?.trim();
    if (configured) return configured;

    const candidates: string[] = [];
    if (process.env.PREFIX) candidates.push(path.join(process.env.PREFIX, 'bin', 'ffprobe'));
    candidates.push('/data/data/com.termux/files/usr/bin/ffprobe');
    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate)) return candidate;
        } catch { /* continue through system and bundled candidates */ }
    }

    const executable = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
    for (const directory of (process.env.PATH || '').split(path.delimiter)) {
        if (!directory) continue;
        const candidate = path.join(directory, executable);
        try {
            if (fs.existsSync(candidate)) return candidate;
        } catch { /* continue */ }
    }

    try {
        // Load lazily: upstream ffprobe-static may throw during import on Android.
        const bundled = require('ffprobe-static') as string | { path?: string } | null;
        if (typeof bundled === 'string' && bundled) return bundled;
        if (typeof bundled === 'object' && bundled !== null && typeof bundled.path === 'string' && bundled.path) {
            return bundled.path;
        }
    } catch { /* use PATH lookup at spawn time for minimal installations */ }
    return 'ffprobe';
}

export const defaultVideoProbeRunner: VideoProbeRunner = (filePath, signal) =>
    new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason ?? new Error('FFprobe aborted.'));
            return;
        }
        const timeoutMs = Math.max(1000, Number.parseInt(process.env.AGENTIC_FFPROBE_TIMEOUT_MS || '15000', 10) || 15000);
        const child = spawnProbe(
            resolveFfprobeBinary(),
            ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=codec_type,codec_name,width,height,duration', '-of', 'json', filePath],
            { stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let stdout = '';
        let stderr = '';
        let settled = false;
        let stopReason: Error | undefined;
        let killTimer: NodeJS.Timeout | undefined;
        const cleanup = () => {
            clearTimeout(timer);
            if (killTimer) clearTimeout(killTimer);
            signal?.removeEventListener('abort', onAbort);
        };
        const stop = (reason: Error) => {
            if (stopReason || settled) return;
            stopReason = reason;
            try {
                child.kill('SIGTERM');
                killTimer = setTimeout(() => {
                    try { child.kill('SIGKILL'); } catch { /* process may have exited */ }
                }, 1000);
                killTimer.unref?.();
            } catch { /* close event remains the completion boundary */ }
        };
        const onAbort = () => stop(signal?.reason instanceof Error ? signal.reason : new Error('FFprobe aborted.'));
        const timer = setTimeout(() => stop(new Error('FFprobe timed out while validating the rendered video.')), timeoutMs);
        timer.unref?.();
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted) onAbort();

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
            stdout += chunk;
            if (stdout.length > 1024 * 1024) stop(new Error('FFprobe output exceeded the validation limit.'));
        });
        child.stderr.on('data', (chunk: string) => {
            stderr += chunk;
            if (stderr.length > 64 * 1024) stop(new Error('FFprobe diagnostics exceeded the validation limit.'));
        });
        child.on('error', (error) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(stopReason ?? error);
        });
        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (stopReason) {
                reject(stopReason);
                return;
            }
            if (code !== 0) {
                reject(new Error(stderr.trim() || `FFprobe exited with status ${code}.`));
                return;
            }
            resolve(stdout);
        });
    });

export async function verifyRenderedVideo(
    filePath: string,
    runFfprobe: VideoProbeRunner = defaultVideoProbeRunner,
    signal?: AbortSignal,
): Promise<VerifiedVideoMetadata> {
    if (signal?.aborted) throw signal.reason ?? new Error('Video verification aborted.');
    if (!fs.existsSync(filePath)) throw new Error('Rendered video file does not exist.');
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size <= 0) throw new Error('Rendered video file is empty or unreadable.');

    let probe: {
        format?: { duration?: string; format_name?: string };
        streams?: Array<{
            codec_type?: string;
            codec_name?: string;
            width?: number;
            height?: number;
            duration?: string;
        }>;
    };
    try {
        probe = JSON.parse(await runFfprobe(filePath, signal));
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`FFprobe could not validate the rendered video: ${message}`);
    }

    const streams = Array.isArray(probe.streams) ? probe.streams : [];
    const video = streams.find((stream) => stream.codec_type === 'video');
    if (!video) throw new Error('Rendered file has no video stream.');
    if (!probe.format?.format_name?.split(',').some((name) => name === 'mp4')) {
        throw new Error('Rendered file is not a valid MP4 container.');
    }

    const durationSeconds = Number.parseFloat(probe.format?.duration || video.duration || '');
    const width = Number(video.width);
    const height = Number(video.height);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error('Rendered video has no valid duration.');
    if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
        throw new Error('Rendered video has invalid dimensions.');
    }

    return {
        durationSeconds,
        width,
        height,
        hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
        videoCodec: typeof video.codec_name === 'string' ? video.codec_name : null,
    };
}
