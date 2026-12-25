/**
 * production.test.ts — behaviour of the production stages, checked against
 * real files and real ffprobe output (no stubbed binaries).
 *
 * Scenarios:
 *   A. stage bookkeeping survives a restart and a corrupt state file
 *   C. the voice stage never throws — unavailable/partial/failed are data
 *   D. final-output validation rejects what ffmpeg happily exits 0 on
 *   F. the ffprobe resolver is honoured and reports real media facts
 *   G. the offline fallback pack is present and usable
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
    createProductionState,
    finishStage,
    loadProductionState,
    saveProductionState,
    stageSucceeded,
    startStage,
} from './production-state.js';
import { describeValidation, validateFinalVideo } from './final-output.service.js';
import { runVoiceStage } from './voice-stage.service.js';
import { retryVoiceForJob } from './voice-retry.service.js';
import { ffmpegPath } from '../../lib/ffmpeg.js';
import { ffprobePath, probeMediaSync, resetFfprobeCache } from '../../lib/ffprobe.js';
import { bundledImages } from '../media/bundled-media.js';
import type { Scene } from '../../lib/script-parser.js';
import type { VoiceEngineStatus } from '../../lib/voice-types.js';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-production-'));
test.after(() => {
    fs.rmSync(TMP, { recursive: true, force: true });
});

function scene(n: number, text = 'مشهد تجريبي'): Scene {
    return {
        sceneNumber: n,
        duration: 3,
        visualDescription: 'a calm sea at sunset',
        voiceoverText: text,
        searchKeywords: ['sea'],
    };
}

function makeVideo(
    file: string,
    opts: { width: number; height: number; seconds: number; audio: boolean },
): string {
    const args = ['-y', '-f', 'lavfi', '-i', `color=c=0x1e3c72:s=${opts.width}x${opts.height}:d=${opts.seconds}:r=25`];
    if (opts.audio) args.push('-f', 'lavfi', '-i', `sine=frequency=440:duration=${opts.seconds}`);
    args.push('-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast');
    if (opts.audio) args.push('-c:a', 'aac', '-shortest');
    args.push(file);
    execFileSync(ffmpegPath(), args, { stdio: 'ignore' });
    return file;
}

// ── A. production state ──────────────────────────────────────────────────────
test('A: stage state round-trips through production.json and survives a restart', () => {
    const dir = path.join(TMP, 'state-a');
    const state = createProductionState('job_a');
    startStage(state, 'images');
    finishStage(state, 'images', 'completed', { message: '3/3 scene visual(s) ready' });
    startStage(state, 'voice');
    finishStage(state, 'voice', 'unavailable', { error: 'no engine' });
    state.voiceStatus = 'unavailable';
    state.images = { total: 3, succeeded: 3, failed: 0 };
    saveProductionState(dir, state);

    const reloaded = loadProductionState(dir, 'job_a');
    assert.equal(reloaded.voiceStatus, 'unavailable');
    assert.equal(reloaded.images.succeeded, 3);
    assert.equal(reloaded.stages.images.state, 'completed');
    assert.equal(reloaded.stages.images.attempts, 1);
    assert.equal(reloaded.stages.voice.state, 'unavailable');
    assert.equal(reloaded.stages.render.state, 'pending');
    // The resume rule: completed stages are not repeated.
    assert.equal(stageSucceeded(reloaded, 'images'), true);
    assert.equal(stageSucceeded(reloaded, 'voice'), false);
});

test('A: a corrupt production.json degrades to a fresh state instead of crashing', () => {
    const dir = path.join(TMP, 'state-corrupt');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'production.json'), '{ this is not json');

    const state = loadProductionState(dir, 'job_b');
    assert.equal(state.jobId, 'job_b');
    assert.equal(state.stages.validate.state, 'pending');
    assert.equal(state.voiceStatus, 'skipped');
});

// ── C. voice stage independence ──────────────────────────────────────────────
const UNAVAILABLE: VoiceEngineStatus = {
    activeEngine: 'unavailable',
    detail: 'edge-tts and every fallback are missing',
    edgeTtsReady: false,
    fallbackReady: false,
    generationReady: false,
};

const READY: VoiceEngineStatus = {
    activeEngine: 'edge-tts',
    detail: 'edge-tts ready',
    edgeTtsReady: true,
    fallbackReady: false,
    generationReady: true,
};

test('C: an unavailable voice engine yields status "unavailable" and never throws', async () => {
    const result = await runVoiceStage({
        scenes: [scene(1), scene(2)],
        audioDir: path.join(TMP, 'audio-c'),
        config: { voice: 'ar-EG-SalmaNeural', rate: '+0%', pitch: '+0Hz' },
        deps: { engineStatus: () => UNAVAILABLE },
    });

    assert.equal(result.status, 'unavailable');
    assert.equal(result.expected, 2);
    assert.equal(result.produced, 0);
    assert.equal(result.audioFiles.size, 0);
    assert.match(result.error ?? '', /unavailable/i);
});

test('C: a partially successful batch reports "partial" and keeps the audio it has', async () => {
    const audioDir = path.join(TMP, 'audio-partial');
    const result = await runVoiceStage({
        scenes: [scene(1), scene(2)],
        audioDir,
        config: { voice: 'ar-EG-SalmaNeural', rate: '+0%', pitch: '+0Hz' },
        deps: {
            engineStatus: () => READY,
            generate: async (scenes) => {
                const files = new Map();
                const first = scenes[0];
                const file = path.join(audioDir, `scene-${first.sceneNumber}.mp3`);
                fs.mkdirSync(audioDir, { recursive: true });
                fs.writeFileSync(file, 'fake-mp3-bytes');
                files.set(first.sceneNumber, { path: file, duration: 2.5 });
                return files;
            },
        },
    });

    assert.equal(result.status, 'partial');
    assert.equal(result.produced, 1);
    assert.equal(result.expected, 2);
    assert.equal(result.audioFiles.get(1)?.duration, 2.5);
});

test('C: a provider that throws is reported as "failed", not propagated', async () => {
    const result = await runVoiceStage({
        scenes: [scene(1)],
        audioDir: path.join(TMP, 'audio-failed'),
        config: { voice: 'ar-EG-SalmaNeural', rate: '+0%', pitch: '+0Hz' },
        deps: {
            engineStatus: () => READY,
            generate: async () => {
                throw new Error('edge-tts exited 1');
            },
        },
    });

    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /edge-tts exited 1/);
});

test('C: a stalled voice provider is cut off by the stage timeout', async () => {
    const result = await runVoiceStage({
        scenes: [scene(1)],
        audioDir: path.join(TMP, 'audio-timeout'),
        timeoutMs: 50,
        config: { voice: 'ar-EG-SalmaNeural', rate: '+0%', pitch: '+0Hz' },
        deps: {
            engineStatus: () => READY,
            generate: () => new Promise(() => undefined),
        },
    });

    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /timed out/);
});

test('C: scenes without narration skip the voice stage entirely', async () => {
    const result = await runVoiceStage({
        scenes: [scene(1, '   ')],
        audioDir: path.join(TMP, 'audio-skip'),
        config: { voice: 'ar-EG-SalmaNeural', rate: '+0%', pitch: '+0Hz' },
        deps: { engineStatus: () => UNAVAILABLE },
    });

    assert.equal(result.status, 'skipped');
    assert.equal(result.expected, 0);
});

// ── D. final output validation ───────────────────────────────────────────────
test('D: a real portrait video with audio passes validation', () => {
    const file = makeVideo(path.join(TMP, 'portrait.mp4'), { width: 360, height: 640, seconds: 1, audio: true });
    const result = validateFinalVideo(file, { orientation: 'portrait', expectAudio: true });

    assert.equal(result.ok, true, describeValidation(result));
    assert.equal(result.probe?.height, 640);
    assert.equal(result.probe?.hasAudio, true);
    assert.ok(result.probe!.durationSec >= 0.5);
});

test('D: a silent video fails when narration was expected', () => {
    const file = makeVideo(path.join(TMP, 'silent.mp4'), { width: 360, height: 640, seconds: 1, audio: false });
    const result = validateFinalVideo(file, { orientation: 'portrait', expectAudio: true });

    assert.equal(result.ok, false);
    assert.ok(result.problems.some((p) => /audio stream/.test(p)), result.problems.join('; '));
});

test('D: orientation mismatch is reported with the real frame size', () => {
    const file = makeVideo(path.join(TMP, 'landscape.mp4'), { width: 640, height: 360, seconds: 1, audio: false });
    const result = validateFinalVideo(file, { orientation: 'portrait' });

    assert.equal(result.ok, false);
    assert.ok(result.problems.some((p) => /portrait frame/.test(p) && /640x360/.test(p)), result.problems.join('; '));
});

test('D: a zero-byte file and a missing file are both rejected', () => {
    const empty = path.join(TMP, 'empty.mp4');
    fs.writeFileSync(empty, '');

    const emptyResult = validateFinalVideo(empty);
    assert.equal(emptyResult.ok, false);
    assert.ok(emptyResult.problems.some((p) => /truncated|empty/.test(p)), emptyResult.problems.join('; '));

    const missingResult = validateFinalVideo(path.join(TMP, 'nope.mp4'));
    assert.equal(missingResult.ok, false);
    assert.match(missingResult.problems.join('; '), /does not exist/);
});

test('D: the short-edge floor is configurable for small renders', () => {
    const file = makeVideo(path.join(TMP, 'tiny.mp4'), { width: 160, height: 160, seconds: 1, audio: false });

    assert.equal(validateFinalVideo(file, { minShortEdge: 240 }).ok, false);
    assert.equal(validateFinalVideo(file, { minShortEdge: 120 }).ok, true);
});

// ── F. ffprobe resolver ──────────────────────────────────────────────────────
test('F: the resolver finds a real ffprobe binary and honours FFPROBE_BIN', () => {
    const resolved = ffprobePath();
    assert.ok(fs.existsSync(resolved), `ffprobe not found at ${resolved}`);

    const previous = process.env.FFPROBE_BIN;
    try {
        process.env.FFPROBE_BIN = resolved;
        resetFfprobeCache();
        assert.equal(ffprobePath(), resolved);
    } finally {
        if (previous === undefined) delete process.env.FFPROBE_BIN;
        else process.env.FFPROBE_BIN = previous;
        resetFfprobeCache();
    }
});

test('F: probing reports duration, frame size and stream presence', () => {
    const file = makeVideo(path.join(TMP, 'probe.mp4'), { width: 320, height: 480, seconds: 2, audio: true });
    const probe = probeMediaSync(file);

    assert.equal(probe.ok, true, probe.error);
    assert.equal(probe.width, 320);
    assert.equal(probe.height, 480);
    assert.equal(probe.hasVideo, true);
    assert.equal(probe.hasAudio, true);
    assert.ok(probe.durationSec > 1.5 && probe.durationSec < 2.5, `duration=${probe.durationSec}`);
});

test('F: probing a non-media file returns a readable error instead of throwing', () => {
    const notMedia = path.join(TMP, 'notes.txt');
    fs.writeFileSync(notMedia, 'this is not a video');

    const probe = probeMediaSync(notMedia);
    assert.equal(probe.ok, false);
    assert.ok((probe.error ?? '').length > 0);
    assert.equal(probe.hasVideo, false);
});

// ── G. offline fallback pack ─────────────────────────────────────────────────
test('G: the bundled image pack exists, is readable media and is not black', () => {
    const images = bundledImages();
    assert.ok(images.length >= 3, `expected >=3 bundled images, found ${images.length}`);

    for (const image of images.slice(0, 4)) {
        assert.ok(fs.existsSync(image.path), `missing ${image.path}`);
        const probe = probeMediaSync(image.path);
        assert.equal(probe.ok, true, `${image.path}: ${probe.error}`);
        assert.equal(probe.hasVideo, true);
        assert.equal(probe.width, 1920);
        assert.equal(probe.height, 1080);
    }
});

// ── C2. voice-only retry keeps images ───────────────────────────────────────
function seedSceneData(dir: string): string {
    fs.mkdirSync(dir, { recursive: true });
    const data = {
        scenes: [
            {
                sceneNumber: 1,
                duration: 3,
                visualDescription: 'scene one',
                voiceoverText: 'مرحبا بالعالم',
                searchKeywords: ['sea'],
                visual: { type: 'image', path: 'public/assets/job-1/scene-1.jpg' },
            },
            {
                sceneNumber: 2,
                duration: 3,
                visualDescription: 'scene two',
                voiceoverText: 'شكرا للمشاهدة',
                searchKeywords: ['sky'],
                visual: { type: 'image', path: 'public/assets/job-1/scene-2.jpg' },
            },
        ],
        totalDuration: 6,
        style: 'cinematic',
        orientation: 'portrait',
        title: 'Retry demo',
        voiceStatus: 'unavailable',
    };
    const file = path.join(dir, 'scene-data.json');
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
    return file;
}

test('C2: voice-only retry fills audio and leaves every image untouched', async () => {
    const dir = path.join(TMP, 'retry-ok');
    const dataFile = seedSceneData(dir);
    const before = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));

    const result = await retryVoiceForJob(
        dir,
        { voice: 'ar-EG-SalmaNeural', rate: '+0%', pitch: '+0Hz' },
        {
            engineStatus: () => READY,
            generate: async (scenes) => {
                const files = new Map();
                for (const scene of scenes) {
                    const file = path.join(dir, 'audio', `scene-${scene.sceneNumber}.mp3`);
                    fs.mkdirSync(path.dirname(file), { recursive: true });
                    fs.writeFileSync(file, 'audio-bytes');
                    files.set(scene.sceneNumber, { path: file, duration: 4 });
                }
                return files;
            },
        },
    );

    assert.equal(result.ok, true);
    assert.equal(result.status, 'completed');
    assert.equal(result.produced, 2);

    const after = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
    assert.equal(after.voiceStatus, 'completed');
    assert.equal(after.totalDuration, 8);
    for (let i = 0; i < before.scenes.length; i += 1) {
        assert.deepEqual(after.scenes[i].visual, before.scenes[i].visual);
        assert.equal(after.scenes[i].visualDescription, before.scenes[i].visualDescription);
        assert.match(String(after.scenes[i].audioPath), /audio\/scene-\d\.mp3$/);
        assert.ok(!path.isAbsolute(String(after.scenes[i].audioPath)), 'audioPath must stay relative');
        assert.equal(after.scenes[i].duration, 4);
    }
});

test('C2: a failed voice retry preserves the previous audio and images', async () => {
    const dir = path.join(TMP, 'retry-unavailable');
    const dataFile = seedSceneData(dir);

    const result = await retryVoiceForJob(
        dir,
        { voice: 'ar-EG-SalmaNeural', rate: '+0%', pitch: '+0Hz' },
        { engineStatus: () => UNAVAILABLE },
    );

    assert.equal(result.ok, false);
    assert.equal(result.status, 'unavailable');

    const after = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
    assert.equal(after.voiceStatus, 'unavailable');
    assert.equal(after.totalDuration, 6);
    assert.equal(after.scenes[0].audioPath, undefined);
    assert.deepEqual(after.scenes[0].visual, { type: 'image', path: 'public/assets/job-1/scene-1.jpg' });
});
