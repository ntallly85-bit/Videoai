import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MAX_SCENE_ASSET_BYTES, decodeUploadedImage, storeSceneAsset } from './scene-asset.js';

/** 1x1 PNG, base64 — a real image payload, no provider call involved. */
const PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const JPEG_BASE64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ==';

test('decodeUploadedImage accepts raw base64 and data URIs', () => {
    const raw = decodeUploadedImage(PNG_BASE64);
    assert.equal(raw.subarray(0, 4).toString('latin1'), '\x89PNG');
    const uri = decodeUploadedImage(`data:image/png;base64,${PNG_BASE64}`);
    assert.deepEqual(uri, raw);
});

test('decodeUploadedImage rejects empty, oversized and non-image payloads', () => {
    assert.throws(() => decodeUploadedImage(''), /empty/i);
    assert.throws(() => decodeUploadedImage(Buffer.from('not an image at all, just text').toString('base64')), /not a PNG/i);

    const oversized = Buffer.alloc(MAX_SCENE_ASSET_BYTES + 1024, 0x89);
    assert.throws(() => decodeUploadedImage(oversized.toString('base64')), /larger than/i);
});

test('storeSceneAsset writes the bytes under the target directory with a real extension', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-attach-'));
    try {
        const bytes = decodeUploadedImage(JPEG_BASE64);
        const stored = storeSceneAsset(2, bytes, dir);
        assert.match(stored.name, /^scene-3-[0-9a-f]{10}\.jpg$/);
        assert.equal(stored.url, `/assets/input/visuals/${stored.name}`);
        assert.equal(stored.bytes, bytes.length);
        assert.deepEqual(fs.readFileSync(path.join(dir, stored.name)), bytes);
        assert.equal(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp')).length, 0, 'no temp file is left behind');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
