import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import {
    disposePreparedReferences,
    prepareReferenceImages,
    referenceStrategy,
    resolveReferencePath,
} from './references.js';
import type { VisualIdentityProfile } from './types.js';

async function makeImage(file: string, color: { r: number; g: number; b: number }): Promise<void> {
    await sharp({ create: { width: 96, height: 96, channels: 3, background: color } }).png().toFile(file);
}

function profile(overrides: Partial<VisualIdentityProfile> = {}): VisualIdentityProfile {
    return {
        id: 'visual-identity_1',
        kind: 'visual-identity',
        name: 'Host',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...overrides,
    };
}

test('collage strategy merges several references into one square tile', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-collage-'));
    try {
        const a = path.join(dir, 'a.png');
        const b = path.join(dir, 'b.png');
        const c = path.join(dir, 'c.png');
        await makeImage(a, { r: 255, g: 0, b: 0 });
        await makeImage(b, { r: 0, g: 255, b: 0 });
        await makeImage(c, { r: 0, g: 0, b: 255 });
        const identity = profile({ character: { referenceImages: [a, b, c] } });

        const refs = await prepareReferenceImages(identity);
        assert.equal(refs.length, 1);
        assert.notEqual(refs[0], a);
        const meta = await sharp(refs[0]).metadata();
        assert.equal(meta.width, 1024);
        assert.equal(meta.height, 1024);
        disposePreparedReferences(refs);
        assert.equal(fs.existsSync(refs[0]), false, 'collage should be deleted on dispose');
        assert.equal(fs.existsSync(a), true, 'user files must never be deleted');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('first and all strategies keep the original files', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-refs-'));
    try {
        const a = path.join(dir, 'a.png');
        const b = path.join(dir, 'b.png');
        await makeImage(a, { r: 255, g: 0, b: 0 });
        await makeImage(b, { r: 0, g: 255, b: 0 });

        const first = await prepareReferenceImages(profile({ character: { referenceImages: [a, b], referenceStrategy: 'first' } }));
        assert.deepEqual(first, [a]);

        const all = await prepareReferenceImages(profile({ character: { referenceImages: [a, b], referenceStrategy: 'all' } }));
        assert.deepEqual(all, [a, b]);

        const single = await prepareReferenceImages(profile({ character: { referenceImages: [a] } }));
        assert.deepEqual(single, [a]);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('missing references are skipped and an empty identity yields no references', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-missing-'));
    try {
        const a = path.join(dir, 'a.png');
        await makeImage(a, { r: 10, g: 10, b: 10 });
        const refs = await prepareReferenceImages(profile({ character: { referenceImages: [path.join(dir, 'nope.png'), a] } }));
        assert.deepEqual(refs, [a]);
        assert.deepEqual(await prepareReferenceImages(profile()), []);
        assert.deepEqual(await prepareReferenceImages(undefined), []);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('referenceStrategy defaults to collage and honours explicit values', () => {
    assert.equal(referenceStrategy(profile()), 'collage');
    assert.equal(referenceStrategy(profile({ character: { referenceStrategy: 'first' } })), 'first');
    assert.equal(referenceStrategy(profile({ character: { referenceStrategy: 'all' } })), 'all');
});

test('resolveReferencePath accepts absolute and project-relative paths only when they exist', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-path-'));
    try {
        const file = path.join(dir, 'x.png');
        fs.writeFileSync(file, 'x');
        assert.equal(resolveReferencePath(file), file);
        assert.equal(resolveReferencePath(path.join(dir, 'missing.png')), null);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
