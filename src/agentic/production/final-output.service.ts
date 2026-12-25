/**
 * final-output.service.ts — the gate that decides whether a job may be marked
 * `completed`.
 *
 * A file existing is not proof of a usable video: ffmpeg exits 0 after writing
 * a truncated or stream-less container, and a failed Remotion render can leave
 * a zero-byte MP4 behind. Every claim of success here is backed by ffprobe.
 */
import * as fs from 'fs';
import { probeMediaSync, type MediaProbe } from '../../lib/ffprobe.js';

export type Orientation = 'portrait' | 'landscape' | 'square';

export interface FinalVideoExpectations {
    /** Frame orientation the job asked for. Portrait must be taller than wide. */
    orientation?: Orientation;
    /** Minimum duration in seconds. Anything shorter is treated as a failed render. */
    minDurationSec?: number;
    /** Minimum size of the short edge, in pixels. */
    minShortEdge?: number;
    /**
     * true  → the final video MUST carry audio (narration/music expected)
     * false → the final video MUST NOT carry audio
     * undefined → audio is acceptable either way
     */
    expectAudio?: boolean;
}

export interface FinalVideoValidation {
    ok: boolean;
    file: string;
    probe?: MediaProbe;
    problems: string[];
}

const DEFAULTS = {
    minDurationSec: 0.5,
    minShortEdge: 240,
};

function checkOrientation(probe: MediaProbe, orientation: Orientation): string | null {
    if (!probe.width || !probe.height) return 'ffprobe reported no frame size';
    if (orientation === 'portrait' && probe.height <= probe.width) {
        return `expected a portrait frame (taller than wide), got ${probe.width}x${probe.height}`;
    }
    if (orientation === 'landscape' && probe.width <= probe.height) {
        return `expected a landscape frame (wider than tall), got ${probe.width}x${probe.height}`;
    }
    if (orientation === 'square' && Math.abs(probe.width - probe.height) > 2) {
        return `expected a square frame, got ${probe.width}x${probe.height}`;
    }
    return null;
}

/**
 * Validate the rendered MP4. Returns every problem found (not just the first)
 * so the UI can show a real reason instead of a generic "render failed".
 */
export function validateFinalVideo(file: string, expectations: FinalVideoExpectations = {}): FinalVideoValidation {
    const problems: string[] = [];

    let size = 0;
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile()) problems.push('output path is not a file');
        size = stat.size;
    } catch {
        return { ok: false, file, problems: ['final video file does not exist'] };
    }

    if (size < 1024) problems.push(`final video is empty or truncated (${size} bytes)`);

    const probe = probeMediaSync(file);
    if (!probe.ok) {
        problems.push(`ffprobe could not read the file: ${probe.error || 'unknown error'}`);
        return { ok: false, file, probe, problems };
    }

    if (!probe.hasVideo) problems.push('no video stream in the final file');

    const minDuration = expectations.minDurationSec ?? DEFAULTS.minDurationSec;
    if (!(probe.durationSec >= minDuration)) {
        problems.push(`duration ${probe.durationSec.toFixed(2)}s is below the ${minDuration}s minimum`);
    }

    const minEdge = expectations.minShortEdge ?? DEFAULTS.minShortEdge;
    if (probe.hasVideo && Math.min(probe.width, probe.height) < minEdge) {
        problems.push(`frame ${probe.width}x${probe.height} is smaller than the ${minEdge}px minimum`);
    }

    if (probe.hasVideo && expectations.orientation) {
        const orientationProblem = checkOrientation(probe, expectations.orientation);
        if (orientationProblem) problems.push(orientationProblem);
    }

    if (expectations.expectAudio === true && !probe.hasAudio) {
        problems.push('expected an audio stream but the final video is silent');
    }
    if (expectations.expectAudio === false && probe.hasAudio) {
        problems.push('expected a silent video but an audio stream is present');
    }

    return { ok: problems.length === 0, file, probe, problems };
}

/** One-line, user-facing summary of a validation result. */
export function describeValidation(result: FinalVideoValidation): string {
    if (result.ok) {
        const probe = result.probe;
        const dims = probe ? `${probe.width}x${probe.height}` : 'unknown size';
        const dur = probe ? `${probe.durationSec.toFixed(2)}s` : 'unknown duration';
        return `Valid MP4 (${dims}, ${dur}${probe?.hasAudio ? ', audio' : ', silent'})`;
    }
    return result.problems.join('; ');
}
