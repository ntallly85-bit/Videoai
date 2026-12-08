/**
 * trim.test.ts — trim/loop must transcode, not blindly `-c copy`.
 *
 * The pipeline normalizes music to WAV before processing, then asks for an
 * `.mp3` target. `-c copy` into the mp3 muxer fails ("Exactly one MP3 audio
 * stream is required"), the stage swallowed the error, and the music bed kept
 * its full length. These tests pin the real ffmpeg behaviour.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { trimAudio } from './trim.js';
import { loopAudio } from './looper.js';
import { probeDuration } from '../providers/base.js';
import { makeWorkspaceTempDir } from '../../shared/runtime/paths.js';

const FF: string = process.env.FFMPEG_BIN || require('ffmpeg-static');
const dir = makeWorkspaceTempDir('_trim-test-');

function makeWav(name: string, seconds: number): string {
    const p = path.join(dir, name);
    execFileSync(FF, ['-f', 'lavfi', '-i', `sine=frequency=330:duration=${seconds}`, '-ac', '2', '-y', p], {
        stdio: 'ignore',
    });
    return p;
}

test('trim WAV into an mp3 target (the case that used to fail)', async () => {
    const src = makeWav('bed.wav', 6);
    const out = path.join(dir, 'bed_trimmed.mp3');

    await trimAudio(src, out, 2);

    assert.ok(fs.existsSync(out), 'trimmed file must exist');
    const dur = await probeDuration(out);
    assert.ok(dur > 1.5 && dur < 3, `expected ~2s, got ${dur}`);
});

test('trim mp3 into an mp3 target keeps the requested length', async () => {
    const src = path.join(dir, 'bed_trimmed.mp3');
    const out = path.join(dir, 'bed_trimmed_again.mp3');

    await trimAudio(src, out, 1);

    const dur = await probeDuration(out);
    assert.ok(dur > 0.5 && dur < 2, `expected ~1s, got ${dur}`);
});

test('loop passes a long-enough WAV through as a playable mp3', async () => {
    const src = makeWav('long.wav', 4);
    const out = path.join(dir, 'long_looped.mp3');

    await loopAudio(src, out, 2);

    assert.ok(fs.existsSync(out));
    const dur = await probeDuration(out);
    assert.ok(dur > 3, `passthrough should keep ~4s, got ${dur}`);
});

test('loop extends a short WAV to the target duration', async () => {
    const src = makeWav('short.wav', 1);
    const out = path.join(dir, 'short_looped.mp3');

    await loopAudio(src, out, 3);

    const dur = await probeDuration(out);
    assert.ok(dur > 2.5, `expected ~3s, got ${dur}`);
});
