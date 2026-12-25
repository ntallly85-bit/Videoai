/**
 * ffprobe.ts — one resolver + one structured probe for the whole codebase.
 *
 * Why this exists: `ffprobe-static` (3.1.0) ships no ARM64/Android binary and
 * its index.js rejects `process.platform === 'android'`. Call sites that did
 * `require('ffprobe-static').path` therefore broke on Termux, and a few tests
 * that probed `bin/win32/x64/ffprobe.exe` by hand executed a Windows binary on
 * Linux. Both failure modes surfaced as "video rendered but unverifiable".
 *
 * Resolution order:
 *   1) FFPROBE_BIN                     (explicit override)
 *   2) $PREFIX/bin/ffprobe             (Termux)
 *   3) ffprobe on PATH                 (Linux/macOS packages)
 *   4) ffprobe-static                  (bundled desktop binary)
 *
 * Probe results are plain data so callers can decide what "valid" means.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

let cachedPath: string | null = null;

function firstExisting(candidates: Array<string | null | undefined>): string | null {
    for (const candidate of candidates) {
        if (!candidate) continue;
        try {
            if (fs.existsSync(candidate)) return candidate;
        } catch {
            /* unreadable candidate — keep looking */
        }
    }
    return null;
}

function fromPath(): string | null {
    const names = process.platform === 'win32' ? ['ffprobe.exe', 'ffprobe'] : ['ffprobe'];
    const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const candidates: string[] = [];
    for (const dir of dirs) for (const name of names) candidates.push(path.join(dir, name));
    return firstExisting(candidates);
}

function fromBundledPackage(): string | null {
    try {
        const mod = require('ffprobe-static') as { path?: string } | string;
        const resolved = typeof mod === 'string' ? mod : mod?.path;
        return resolved && fs.existsSync(resolved) ? resolved : null;
    } catch {
        return null;
    }
}

/** Resolve a usable ffprobe binary (cached). Throws when none is available. */
export function ffprobePath(): string {
    if (cachedPath) return cachedPath;

    const envBin = process.env.FFPROBE_BIN;
    const resolved =
        (envBin && fs.existsSync(envBin) ? envBin : null) ??
        (process.env.PREFIX ? firstExisting([path.join(process.env.PREFIX, 'bin', 'ffprobe')]) : null) ??
        fromPath() ??
        fromBundledPackage();

    if (!resolved) {
        throw new Error('ffprobe binary not found (set FFPROBE_BIN or install ffmpeg)');
    }
    cachedPath = resolved;
    return cachedPath;
}

/** Test hook — forget the cached binary (e.g. after changing FFPROBE_BIN). */
export function resetFfprobeCache(): void {
    cachedPath = null;
}

export interface MediaStream {
    codecType: string;
    codecName?: string;
    width?: number;
    height?: number;
    durationSec?: number;
}

export interface MediaProbe {
    ok: boolean;
    path: string;
    durationSec: number;
    width: number;
    height: number;
    hasVideo: boolean;
    hasAudio: boolean;
    streams: MediaStream[];
    error?: string;
}

function emptyProbe(file: string, error: string): MediaProbe {
    return {
        ok: false,
        path: file,
        durationSec: 0,
        width: 0,
        height: 0,
        hasVideo: false,
        hasAudio: false,
        streams: [],
        error,
    };
}

/** Probe a media file synchronously. Never throws — failures come back as `ok: false`. */
export function probeMediaSync(file: string, timeoutMs = 20000): MediaProbe {
    let bin: string;
    try {
        bin = ffprobePath();
    } catch (error) {
        return emptyProbe(file, error instanceof Error ? error.message : String(error));
    }

    let raw: string;
    try {
        raw = execFileSync(
            bin,
            ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
            { encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] },
        );
    } catch (error) {
        // ffprobe's own message ("No such file or directory") is far more useful
        // than execFileSync's "Command failed: <full command line>".
        const stderr = (error as { stderr?: Buffer | string })?.stderr?.toString().trim();
        const message = stderr || (error instanceof Error ? error.message : String(error));
        return emptyProbe(file, message.split('\n').filter(Boolean).slice(-2).join(' '));
    }

    let parsed: any;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return emptyProbe(file, 'ffprobe returned unparsable JSON');
    }

    const streams: MediaStream[] = Array.isArray(parsed?.streams)
        ? parsed.streams.map((s: any) => ({
              codecType: String(s?.codec_type || 'unknown'),
              codecName: s?.codec_name ? String(s.codec_name) : undefined,
              width: Number(s?.width) || undefined,
              height: Number(s?.height) || undefined,
              durationSec: Number(s?.duration) || undefined,
          }))
        : [];

    const video = streams.find((s) => s.codecType === 'video');
    const formatDuration = Number(parsed?.format?.duration);
    const streamDuration = streams.reduce((max, s) => Math.max(max, s.durationSec || 0), 0);

    return {
        ok: true,
        path: file,
        durationSec: Number.isFinite(formatDuration) && formatDuration > 0 ? formatDuration : streamDuration,
        width: video?.width || 0,
        height: video?.height || 0,
        hasVideo: Boolean(video),
        hasAudio: streams.some((s) => s.codecType === 'audio'),
        streams,
    };
}

/** Convenience: duration in seconds, 0 when the file cannot be probed. */
export function probeDurationSec(file: string, timeoutMs = 20000): number {
    return probeMediaSync(file, timeoutMs).durationSec;
}
