/**
 * bundled-render.test.ts — offline render paths that broke in production.
 *
 * Guards two defects that shipped while every unit test was green:
 *   K-04  the bundled media pack was excluded by gitignore, so the
 *         "zero-config offline" promise had no media at all;
 *   K-03  ffmpeg 7.1+ refuses to encode a WAV tagged "1 channels (FL)",
 *         which is exactly what the silent-voiceover fallback produced.
 *
 * Neither test touches the network.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execFileSync, spawnSync } from 'child_process';
import type { Plan } from '../../../src/agentic/types.js';

const ffmpeg: string = require('ffmpeg-static');

// Tests run from the repository root (`npm run test:render`).
const BUNDLED_DIR = path.resolve(process.cwd(), 'assets', 'bundled', 'images');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avs-bundled-e2e-'));
const JOB_ID = 'bundled_e2e_job';
const WS_ROOT = path.join(TMP_ROOT, 'workspace', 'jobs', JOB_ID);
const ASSETS_DIR = path.join(WS_ROOT, 'assets');
const AUDIO_DIR = path.join(WS_ROOT, 'audio');
const OUTPUT_DIR = path.join(TMP_ROOT, 'output', JOB_ID);

for (const dir of [ASSETS_DIR, AUDIO_DIR, OUTPUT_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
}

function bundledStills(limit: number): string[] {
    return fs
        .readdirSync(BUNDLED_DIR)
        .filter((f) => /\.(png|jpe?g)$/i.test(f))
        .sort()
        .slice(0, limit)
        .map((f) => path.join(BUNDLED_DIR, f));
}

/** ffmpeg -i prints container metadata on stderr and exits non-zero. */
function probe(file: string): string {
    const res = spawnSync(ffmpeg, ['-i', file], { encoding: 'utf8' });
    return `${res.stderr ?? ''}${res.stdout ?? ''}`;
}

function makePlan(sceneCount: number, durationSec: number): Plan {
    return {
        jobId: JOB_ID,
        title: 'Bundled E2E',
        orientation: 'portrait',
        voice: 'en-US-JennyNeural',
        musicQuery: 'ambient',
        scenes: Array.from({ length: sceneCount }, (_, i) => ({
            sceneNumber: i + 1,
            voiceoverText: `Scene ${i + 1}.`,
            searchKeywords: ['test'],
            visualPreference: 'image' as const,
            durationSec,
        })),
        totalDurationSec: sceneCount * durationSec,
    };
}

function makeResult(
    plan: Plan,
    assets: Array<{ sceneIndex: number; localPath: string }>,
    voiceovers: unknown,
) {
    return {
        backend: 'agent',
        plan,
        workspace: {
            root: WS_ROOT,
            assetsDir: ASSETS_DIR,
            imagesDir: path.join(ASSETS_DIR, 'images'),
            videosDir: path.join(ASSETS_DIR, 'videos'),
            musicDir: path.join(ASSETS_DIR, 'music'),
            audioDir: AUDIO_DIR,
            verificationDir: path.join(WS_ROOT, 'verification'),
            jobId: JOB_ID,
        },
        candidates: [],
        decisions: [],
        gate: { pass: true, checks: [] },
        manifest: {
            assets: assets.map((a) => ({
                sceneIndex: a.sceneIndex,
                kind: 'image' as const,
                localPath: a.localPath,
                durationSec: plan.scenes[a.sceneIndex].durationSec,
            })),
            voiceoverDriven: Boolean(voiceovers),
        },
        voiceovers,
        fullyAgentDriven: true,
    } as any;
}

test('bundled media pack is present in the repository', () => {
    const stills = bundledStills(4);
    assert.equal(stills.length, 4, `expected 4 bundled stills, found ${stills.length}`);
    for (const still of stills) {
        assert.ok(fs.statSync(still).size > 1000, `${path.basename(still)} should not be empty`);
    }
});

test('E2E offline: two scenes render from bundled stills only', async () => {
    const { renderAgenticSlideshow } = await import('../../../src/agentic/orchestrator/render.js');

    const stills = bundledStills(2);
    assert.equal(stills.length, 2, 'need two bundled stills');

    const plan = makePlan(2, 4);
    const result = makeResult(
        plan,
        stills.map((localPath, sceneIndex) => ({ sceneIndex, localPath })),
        null,
    );

    const outPath = path.join(OUTPUT_DIR, 'bundled_offline.mp4');
    const outputFile = await renderAgenticSlideshow(result, {
        outPath,
        crossfadeSec: 0,
        burnCaptions: false,
        vignette: false,
        sfx: false,
    });

    assert.ok(fs.existsSync(outputFile), `output should exist: ${outputFile}`);
    const size = fs.statSync(outputFile).size;
    assert.ok(size > 10_000, `output should hold real video data, got ${size} bytes`);

    const info = probe(outputFile);
    assert.match(info, /Video: h264/, 'output should carry an H.264 stream');
    assert.match(info, /Duration: 00:00:0[78]/, 'two 4s scenes should render ~8s of video');
});

test('E2E offline: a "1 channels (FL)" voiceover WAV still encodes', async () => {
    const { renderAgenticSlideshow } = await import('../../../src/agentic/orchestrator/render.js');

    // Reproduce the exact artifact the silent-voiceover fallback used to write
    // before the fix: `cl=1` yields the non-standard "1 channels (FL)" layout,
    // which ffmpeg 7.1+ refuses to feed into the AAC encoder.
    const wav = path.join(AUDIO_DIR, 'scene_1_voice_fl.wav');
    execFileSync(
        ffmpeg,
        ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=1', '-t', '4', '-q:a', '0', wav],
        { stdio: 'ignore' },
    );
    assert.ok(fs.existsSync(wav), 'voiceover WAV should exist');

    const plan = makePlan(1, 4);
    const result = makeResult(plan, [{ sceneIndex: 0, localPath: bundledStills(1)[0] }], {
        scenes: [{ sceneIndex: 0, audioPath: wav }],
    });

    const outPath = path.join(OUTPUT_DIR, 'fl_layout.mp4');
    const outputFile = await renderAgenticSlideshow(result, {
        outPath,
        crossfadeSec: 0,
        burnCaptions: false,
        vignette: false,
        sfx: false,
    });

    assert.ok(fs.existsSync(outputFile), 'render must survive an FL-layout voiceover');
    assert.ok(fs.statSync(outputFile).size > 10_000, 'output should hold real video data');

    const info = probe(outputFile);
    assert.match(info, /Audio: aac/, 'the AAC track must exist in the output');
});

test('E2E offline: the bundled music bed reaches the final mix', async () => {
    const { renderAgenticSlideshow } = await import('../../../src/agentic/orchestrator/render.js');
    const { getOfflineMusic } = await import('../../../src/agentic/media/offline-mode.js');

    const bed = getOfflineMusic({ title: 'T', topic: 'tests' } as never);
    assert.ok(bed, 'a bundled music bed should resolve');

    const plan = makePlan(1, 4);
    const result = makeResult(plan, [{ sceneIndex: 0, localPath: bundledStills(1)[0] }], null);
    result.manifest.assets.push({ sceneIndex: 0, kind: 'music', localPath: bed, durationSec: 60 });

    const outPath = path.join(OUTPUT_DIR, 'with_music.mp4');
    const outputFile = await renderAgenticSlideshow(result, {
        outPath,
        crossfadeSec: 0,
        burnCaptions: false,
        vignette: false,
        sfx: false,
    });

    const info = probe(outputFile);
    assert.match(info, /Audio: aac/, 'the music bed must be encoded into the output');
    assert.match(info, /Duration: 00:00:0[456]/, 'music must not stretch a 4s scene');
});

after(() => {
    try {
        fs.rmSync(TMP_ROOT, { recursive: true, force: true });
    } catch {
        /* best-effort cleanup */
    }
});
