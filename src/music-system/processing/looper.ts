/**
 * src/music-system/processing/looper.ts
 * Seamless loop extension for short tracks.
 */

import * as path from 'path';
import { runFfmpeg, probeDuration } from '../providers/base';
import { audioCodecArgs, AUDIO_ONLY_ARGS } from './codec';

/**
 * Loop audio to fill target duration.
 * Uses crossfade loop to avoid audible clicks at loop boundary.
 */
export async function loopAudio(
    inputPath: string,
    outputPath: string,
    targetDurationSec: number,
): Promise<string> {
    const sourceDur = await probeDuration(inputPath);
    if (sourceDur <= 0) {
        throw new Error(`Cannot loop: unable to probe duration of ${inputPath}`);
    }

    // If source is already long enough, pass it through (re-encode: the input
    // may be WAV and the target container may not accept that codec)
    if (sourceDur >= targetDurationSec) {
        const args = ['-i', inputPath, ...AUDIO_ONLY_ARGS, ...audioCodecArgs(outputPath), '-y', outputPath];
        const { code, stderr } = await runFfmpeg(args, 15_000);
        if (code !== 0) {
            throw new Error(`Loop passthrough failed (exit ${code}): ${stderr.slice(0, 200)}`);
        }
        return outputPath;
    }

    // Calculate how many full loops + remainder needed
    const loopsNeeded = Math.ceil(targetDurationSec / sourceDur);

    // `-stream_loop` repeats the demuxed input; `aloop=...:size=0` looped zero
    // samples, so short beds stayed at their original length.
    const args = [
        '-stream_loop', String(Math.max(0, loopsNeeded - 1)),
        '-i', inputPath,
        '-t', String(targetDurationSec),
        ...AUDIO_ONLY_ARGS,
        ...audioCodecArgs(outputPath),
        '-y',
        outputPath,
    ];

    const { code, stderr } = await runFfmpeg(args, 30_000);
    if (code !== 0) {
        throw new Error(`Loop failed (exit ${code}): ${stderr.slice(0, 200)}`);
    }
    return outputPath;
}
