import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { logWarn } from '../../shared/logging/runtime-logging';
import { projectRoot } from '../../shared/runtime/paths';

/**
 * Offline (no-network) Arabic narration.
 *
 * Engine order is deliberate:
 *  1. Piper — neural, natural voice (ar_JO-kareem), ~7x faster than realtime on
 *     a laptop CPU and works on Termux when `python-onnxruntime` is available.
 *  2. eSpeak NG — robotic but tiny, packaged for Termux/Linux/Windows; used as
 *     a guaranteed last resort so the feature never depends on the network.
 */

export type LocalEngine = 'piper' | 'espeak';

export interface EngineStatus {
    available: boolean;
    binary?: string;
    model?: string;
    reason?: string;
}

export interface LocalTtsStatus {
    piper: EngineStatus;
    espeak: EngineStatus;
    preferred: LocalEngine | null;
}

function which(binaries: string[]): string | undefined {
    const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const extra = [
        process.env.PREFIX ? path.join(process.env.PREFIX, 'bin') : '',
        '/data/data/com.termux/files/usr/bin',
        path.join(os.homedir(), '.local', 'bin'),
    ].filter(Boolean);
    for (const binary of binaries) {
        // PATH wins: a venv or a user-managed install must be able to override
        // whatever else is lying around. The extras only cover Termux/minimal
        // environments where PATH may be incomplete.
        for (const dir of [...pathDirs, ...extra]) {
            for (const candidate of binaryCandidates(dir, binary)) {
                try {
                    if (fs.existsSync(candidate)) return candidate;
                } catch {
                    /* keep looking */
                }
            }
        }
    }
    return undefined;
}

/** Windows ships consoles as `piper.exe` / `espeak-ng.exe`; PATH lookups must add PATHEXT. */
export function binaryCandidates(
    dir: string,
    binary: string,
    platform: NodeJS.Platform = process.platform,
    pathext: string | undefined = process.env.PATHEXT,
): string[] {
    const base = path.join(dir, binary);
    if (platform !== 'win32') return [base];
    const extensions = (pathext || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean);
    return [base, ...extensions.flatMap((ext) => [base + ext, base + ext.toLowerCase()])];
}


function modelSearchDirs(): string[] {
    const configured = process.env.STORYBOARD_PIPER_MODEL_DIR?.trim();
    return [
        configured ?? '',
        path.join(projectRoot, 'input', 'tts', 'voices'),
        path.join(projectRoot, 'models', 'piper'),
        path.join(os.homedir(), '.local', 'share', 'piper'),
        path.join(os.homedir(), '.piper', 'voices'),
        '/data/data/com.termux/files/home/.local/share/piper',
    ].filter(Boolean);
}

/** Pick an Arabic Piper voice: explicit env wins, then kareem, then any `ar*` model. */
export function resolvePiperModel(): string | undefined {
    const explicit = process.env.STORYBOARD_PIPER_MODEL?.trim();
    if (explicit) return fs.existsSync(explicit) ? explicit : undefined;

    const found: string[] = [];
    for (const dir of modelSearchDirs()) {
        try {
            if (!fs.existsSync(dir)) continue;
            for (const entry of fs.readdirSync(dir)) {
                if (entry.toLowerCase().endsWith('.onnx')) found.push(path.join(dir, entry));
            }
        } catch {
            /* unreadable dir */
        }
    }
    if (found.length === 0) return undefined;
    const preferredName = process.env.STORYBOARD_PIPER_VOICE?.trim()?.toLowerCase();
    if (preferredName) {
        const exact = found.find((file) => path.basename(file).toLowerCase().startsWith(preferredName));
        if (exact) return exact;
    }
    return (
        found.find((file) => /ar[_-]jo[_-]kareem[_-]medium/i.test(file)) ??
        found.find((file) => /(^|\/)ar[_-]/i.test(file)) ??
        undefined
    );
}

let cached: LocalTtsStatus | null = null;

export function detectLocalTts(force = false): LocalTtsStatus {
    if (cached && !force) return cached;
    const piperBinary = which(['piper']);
    const piperModel = resolvePiperModel();
    const espeakBinary = which(['espeak-ng', 'espeak']);

    const piper: EngineStatus =
        piperBinary && piperModel
            ? { available: true, binary: piperBinary, model: piperModel }
            : {
                  available: false,
                  binary: piperBinary,
                  reason: !piperBinary
                      ? 'piper غير مثبّت (pip install piper-tts)'
                      : 'لا يوجد موديل صوت عربي (ar_JO-kareem-medium.onnx)',
              };
    const espeak: EngineStatus = espeakBinary
        ? { available: true, binary: espeakBinary }
        : { available: false, reason: 'espeak-ng غير مثبّت (pkg install espeak-ng / apt install espeak-ng)' };

    cached = { piper, espeak, preferred: piper.available ? 'piper' : espeak.available ? 'espeak' : null };
    return cached;
}

export interface SynthOptions {
    text: string;
    outPath: string;
    rate?: number;
    engine?: LocalEngine;
}

/**
 * Pure argv builders (unit tested; keeps the spawn path obvious).
 *
 * Two Piper CLIs are in the wild: the classic C++ build (`--output_file`) and
 * pip's `piper-tts` (piper1-gpl, `--output-file`). Both accept the text on
 * stdin, so only the output flag differs and a failed first attempt can be
 * retried with the other spelling.
 */
export type PiperArgStyle = 'classic' | 'pip';

export function buildPiperArgs(model: string, outPath: string, rate = 1, style: PiperArgStyle = 'classic'): string[] {
    const lengthScale = (1 / Math.max(0.5, Math.min(2, rate))).toFixed(3);
    const outputFlag = style === 'pip' ? '--output-file' : '--output_file';
    return ['--model', model, outputFlag, outPath, '--length-scale', lengthScale];
}

export function buildEspeakArgs(outPath: string, rate = 1, voice = 'ar'): string[] {
    const wordsPerMinute = Math.round(150 * Math.max(0.5, Math.min(2, rate)));
    return ['-v', voice, '-s', String(wordsPerMinute), '-w', outPath];
}

function runWithInput(binary: string, args: string[], input: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const child = spawn(binary, args, { stdio: ['pipe', 'pipe', 'pipe'] });
        let stderr = '';
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            try {
                child.kill('SIGKILL');
            } catch {
                /* already gone */
            }
            reject(new Error(`انتهت مهلة توليد الصوت (${timeoutMs}ms).`));
        }, timeoutMs);
        child.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
        child.on('error', (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(error);
        });
        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (code === 0) resolve();
            else reject(new Error(`فشل محرّك الصوت (exit ${code}): ${stderr.split('\n').slice(-2).join(' ').trim()}`));
        });
        try {
            child.stdin?.end(input, 'utf8');
        } catch {
            /* stdin closed early; close handler reports the failure */
        }
    });
}

export async function synthesizeLocal(options: SynthOptions): Promise<{ path: string; engine: LocalEngine }> {
    const status = detectLocalTts();
    const engine = options.engine ?? status.preferred;
    if (!engine) {
        throw new Error(
            'لا يوجد محرّك صوت محلي جاهز. ثبّت Piper (pip install piper-tts + موديل عربي) أو eSpeak NG، ثم أعد المحاولة.',
        );
    }
    if (engine === 'piper' && !status.piper.available) {
        throw new Error(`Piper غير متاح: ${status.piper.reason ?? 'سبب غير معروف'}`);
    }
    if (engine === 'espeak' && !status.espeak.available) {
        throw new Error(`eSpeak غير متاح: ${status.espeak.reason ?? 'سبب غير معروف'}`);
    }

    fs.mkdirSync(path.dirname(options.outPath), { recursive: true });
    const temp = `${options.outPath}.part.wav`;
    try {
        if (engine === 'piper') {
            const binary = status.piper.binary as string;
            const model = status.piper.model as string;
            const text = `${options.text}\n`;
            try {
                await runWithInput(binary, buildPiperArgs(model, temp, options.rate ?? 1, 'classic'), text, 180000);
            } catch (classicError) {
                // pip's piper-tts rejects the classic flags; retry with its spelling.
                await runWithInput(binary, buildPiperArgs(model, temp, options.rate ?? 1, 'pip'), text, 180000).catch(
                    (pipError) => {
                        throw new Error(
                            `فشل Piper: ${(pipError as Error).message} (المحاولة الأولى: ${(classicError as Error).message})`,
                        );
                    },
                );
            }
        } else {
            await runWithInput(
                status.espeak.binary as string,
                buildEspeakArgs(temp, options.rate ?? 1),
                options.text,
                60000,
            );
        }
        if (!fs.existsSync(temp) || fs.statSync(temp).size < 2000) {
            throw new Error('محرّك الصوت لم ينتج ملفًا صالحًا.');
        }
        fs.renameSync(temp, options.outPath);
        return { path: options.outPath, engine };
    } catch (error) {
        logWarn('[STORYBOARD][TTS] local synthesis failed:', (error as Error).message);
        try {
            fs.unlinkSync(temp);
        } catch {
            /* nothing to clean */
        }
        throw error;
    }
}

export function resetLocalTtsCache(): void {
    cached = null;
}
