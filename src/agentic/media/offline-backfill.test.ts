/**
 * offline-backfill.test.ts — a scene with no visual candidate must not abort
 * the whole job while the bundled pack is sitting on disk.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bundledBackfillCandidates } from './offline-mode.js';

const videos = [
    { path: '/repo/assets/bundled/videos/a.mp4', width: 1280, height: 720 },
    { path: '/repo/assets/bundled/videos/b.mp4', width: 1280, height: 720 },
];
const images = [{ path: '/repo/assets/bundled/images/c.png', width: 1920, height: 1080 }];

test('no bundled assets means no backfill', () => {
    assert.deepEqual(bundledBackfillCandidates([{ idx: 0 }], new Set(), []), []);
});

test('only uncovered scenes get a bundled candidate', () => {
    const scenes = [{ idx: 0 }, { idx: 1 }, { idx: 2 }];
    const out = bundledBackfillCandidates(scenes, new Set([0, 2]), videos);
    assert.equal(out.length, 1);
    assert.equal(out[0].sceneIndex, 1);
});

test('kind follows the asset extension', () => {
    const out = bundledBackfillCandidates([{ idx: 0 }, { idx: 1 }, { idx: 2 }], new Set(), [...videos, ...images]);
    assert.equal(out[0].kind, 'video');
    assert.equal(out[1].kind, 'video');
    assert.equal(out[2].kind, 'image');
});

test('candidates are marked as bundled CC0 with a stable index range', () => {
    const out = bundledBackfillCandidates([{ idx: 0 }, { idx: 1 }], new Set(), videos, 90);
    assert.deepEqual(
        out.map((c) => c.candidateIndex),
        [90, 91],
    );
    for (const c of out) {
        assert.equal(c.source, 'bundled-offline');
        assert.equal(c.license, 'CC0');
        assert.match(c.url, /^bundled:\/\//);
    }
});

test('pool rotates so consecutive scenes do not reuse one asset', () => {
    const scenes = [{ idx: 0 }, { idx: 1 }, { idx: 2 }];
    const out = bundledBackfillCandidates(scenes, new Set(), videos);
    assert.notEqual(out[0].localPath, out[1].localPath);
    assert.equal(out[2].localPath, out[0].localPath);
});

test('scene keywords carry over so verification sees the same query', () => {
    const out = bundledBackfillCandidates([{ idx: 4, searchKeywords: ['ocean', 'sunset'] }], new Set(), videos);
    assert.deepEqual(out[0].keywords, ['ocean', 'sunset']);
});
