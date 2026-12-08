/**
 * pipeline.test.ts — the processing chain must fill the video's length.
 *
 * Regression: trimming ran before looping, so a 60s bed under a 75s video was
 * capped at 60s and the last 15 seconds had no music at all.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { ProcessingPipeline } from './index.js';
import { probeDuration } from '../providers/base.js';
import { makeWorkspaceTempDir } from '../../shared/runtime/paths.js';

const FF: string = process.env.FFMPEG_BIN || require('ffmpeg-static');

const pipeline = new ProcessingPipeline({
    trimToDuration: true,
    applyFade: true,
    fadeInSec: 0.5,
    fadeOutSec: 1.5,
    normalizeLoudness: true,
    targetLufs: -18,
    enableLooping: true,
});

function bed(name: string, seconds: number): string {
    const dir = makeWorkspaceTempDir('_proc-test-');
    const p = path.join(dir, name);
    execFileSync(FF, ['-f', 'lavfi', '-i', `sine=frequency=300:duration=${seconds}`, '-c:a', 'libmp3lame', '-y', p], {
        stdio: 'ignore',
    });
    return p;
}

test('a bed shorter than the video is looped to the full length', async () => {
    const src = bed('short_bed.mp3', 4);
    const out = path.join(path.dirname(src), 'looped.mp3');

    const result = await pipeline.run(src, out, { role: 'background', targetDurationSec: 10 });

    assert.equal(result.looped, true, 'short bed must be looped');
    const dur = await probeDuration(out);
    assert.ok(dur > 9.5 && dur < 10.6, `expected ~10s, got ${dur}`);
});

test('a bed longer than the video is trimmed, not looped', async () => {
    const src = bed('long_bed.mp3', 8);
    const out = path.join(path.dirname(src), 'trimmed.mp3');

    const result = await pipeline.run(src, out, { role: 'background', targetDurationSec: 3 });

    assert.equal(result.looped, false);
    assert.equal(result.trimmed, true);
    const dur = await probeDuration(out);
    assert.ok(dur > 2.5 && dur < 3.6, `expected ~3s, got ${dur}`);
    assert.ok(fs.statSync(out).size > 5_000);
});
