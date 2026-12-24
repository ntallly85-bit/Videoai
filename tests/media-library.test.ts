import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { localFilesystem } from '../src/infrastructure/filesystem/local-filesystem';

const created: string[] = [];
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-media-'));

after(() => {
    for (const filename of created) {
        try {
            localFilesystem.deleteAsset(filename);
        } catch {
            // already gone
        }
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('media library', () => {
    it('imports a local file and exposes it with size and kind', () => {
        const source = path.join(tempDir, 'clip-fixture.mp4');
        fs.writeFileSync(source, Buffer.alloc(2048, 1));
        const asset = localFilesystem.importAsset(source);
        created.push(asset.filename);
        assert.equal(asset.filename, 'clip-fixture.mp4');
        assert.equal(asset.kind, 'video');
        assert.equal(asset.sizeBytes, 2048);
        assert.ok(asset.assetUrl.includes('clip-fixture.mp4'));
        assert.ok(localFilesystem.listGalleryAssets().some((item) => item.filename === asset.filename && item.sizeBytes === 2048));
    });

    it('verifies a real file and flags an empty one', () => {
        const source = path.join(tempDir, 'audio-fixture.mp3');
        fs.writeFileSync(source, Buffer.alloc(512, 2));
        const asset = localFilesystem.importAsset(source);
        created.push(asset.filename);
        const result = localFilesystem.verifyAsset(asset.filename);
        assert.equal(result.ok, true);
        assert.deepEqual(result.warnings, []);
        assert.equal(result.asset.kind, 'audio');

        const empty = path.join(tempDir, 'empty-fixture.wav');
        fs.writeFileSync(empty, '');
        const emptyAsset = localFilesystem.importAsset(empty);
        created.push(emptyAsset.filename);
        const emptyResult = localFilesystem.verifyAsset(emptyAsset.filename);
        assert.equal(emptyResult.ok, false);
        assert.ok(emptyResult.warnings.some((warning) => warning.includes('فارغ')));
    });

    it('rejects unsupported or missing sources', () => {
        const script = path.join(tempDir, 'notes.txt');
        fs.writeFileSync(script, 'hello');
        assert.throws(() => localFilesystem.importAsset(script), /Invalid file extension/);
        assert.throws(() => localFilesystem.importAsset(path.join(tempDir, 'missing.mp4')), /not found/i);
        assert.throws(() => localFilesystem.verifyAsset('missing.mp4'), /not found/i);
    });
});
