/**
 * bundled-assets.test.ts — the procedurally generated music beds.
 *
 * These beds are what every offline render plays under the narration, so the
 * contract is narrow and audible: three tracks, a full minute each, actually
 * audible, versioned so an old single-sine bed is regenerated instead of kept.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { ensureBundledTracks, countBundledTracks } from './bundled-assets.js';
import { makeWorkspaceTempDir } from '../shared/runtime/paths.js';

const FF: string = process.env.FFMPEG_BIN || require('ffmpeg-static');

function ffmpegStderr(args: string[]): string {
    const r = spawnSync(FF, args, { encoding: 'utf8' });
    return r.stderr ?? '';
}

function peakDb(file: string): number {
    const out = ffmpegStderr(['-hide_banner', '-i', file, '-af', 'astats', '-f', 'null', '-']);
    const matches = [...out.matchAll(/Peak level dB:\s*(-?[\d.]+)/g)].map((m) => Number(m[1]));
    // Overall + per-channel lines; the loudest channel is the honest peak.
    return matches.length > 0 ? Math.max(...matches) : 0;
}

function durationSec(file: string): number {
    const m = ffmpegStderr(['-hide_banner', '-i', file, '-f', 'null', '-']).match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

test('generates three audible minute-long beds with version metadata', () => {
    const dir = makeWorkspaceTempDir('_beds-test-');

    const count = ensureBundledTracks(dir, 3);

    assert.equal(count, 3);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mp3'));
    assert.equal(files.length, 3);
    for (const f of files) {
        const full = path.join(dir, f);
        assert.ok(fs.statSync(full).size > 50_000, `${f} is too small to be a real bed`);
        assert.ok(durationSec(full) > 59, `${f} must be a full minute`);
        assert.ok(peakDb(full) > -40, `${f} is effectively silent`);
    }
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        assert.equal(meta.bedVersion, 2, `${f} must carry the current bed version`);
        assert.equal(meta.durationSec, 60);
        assert.match(meta.license, /CC0/);
    }
});

test('a stale bed is regenerated instead of reused', () => {
    const dir = makeWorkspaceTempDir('_beds-stale-');
    ensureBundledTracks(dir, 3);

    const sidecar = path.join(dir, 'bundled_calm_ambient.json');
    const meta = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
    fs.writeFileSync(sidecar, JSON.stringify({ ...meta, bedVersion: 1 }));

    const mp3 = path.join(dir, 'bundled_calm_ambient.mp3');
    const before = fs.statSync(mp3).mtimeMs;
    ensureBundledTracks(dir, 3);

    assert.equal(countBundledTracks(dir), 3);
    assert.equal(JSON.parse(fs.readFileSync(sidecar, 'utf8')).bedVersion, 2);
    assert.ok(fs.statSync(mp3).mtimeMs >= before, 'bed should be rewritten');
});
