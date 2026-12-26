import * as fs from 'node:fs';
import { spawn } from 'node:child_process';
// @ts-expect-error - ffprobe-static has no type declarations
import ffprobePath from 'ffprobe-static';

export interface VerifiedVideoMetadata {
    durationSeconds: number;
    width: number;
    height: number;
    hasAudio: boolean;
    videoCodec: string | null;
}

export type VideoProbeRunner = (filePath: string) => Promise<string>;

function resolveFfprobeBinary(): string {
    const configured = process.env.FFPROBE_BIN?.trim();
    if (configured) return configured;
    if (typeof ffprobePath === 'string') return ffprobePath;
    return (ffprobePath as { path?: string } | null)?.path || 'ffprobe';
}

export const defaultVideoProbeRunner: VideoProbeRunner = (filePath) =>
    new Promise((resolve, reject) => {
        const timeoutMs = Math.max(1000, Number.parseInt(process.env.AGENTIC_FFPROBE_TIMEOUT_MS || '15000', 10) || 15000);
        const child = spawn(
            resolveFfprobeBinary(),
            ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=codec_type,codec_name,width,height,duration', '-of', 'json', filePath],
            { stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let stdout = '';
        let stderr = '';
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            child.kill('SIGKILL');
            reject(new Error('FFprobe timed out while validating the rendered video.'));
        }, timeoutMs);

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
            stdout += chunk;
            if (stdout.length > 1024 * 1024) child.kill('SIGKILL');
        });
        child.stderr.on('data', (chunk: string) => {
            stderr += chunk;
            if (stderr.length > 64 * 1024) child.kill('SIGKILL');
        });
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
): Promise<VerifiedVideoMetadata> {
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
        probe = JSON.parse(await runFfprobe(filePath));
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
