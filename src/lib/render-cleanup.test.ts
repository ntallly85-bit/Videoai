import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { cleanupRenderMetadata } from './render-cleanup.js';

test('render cleanup preserves scene data while removing disposable metadata', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-render-cleanup-'));
    try {
        const sceneData = path.join(root, 'scene-data.json');
        const thumb = path.join(root, 'thumbnail.jpg');
        const details = path.join(root, 'demo details.txt');
        fs.writeFileSync(sceneData, '{"scenes":[]}');
        fs.writeFileSync(thumb, 'thumb');
        fs.writeFileSync(details, 'metadata');
        cleanupRenderMetadata(root, 'demo');
        assert.equal(fs.existsSync(sceneData), true);
        assert.equal(fs.existsSync(thumb), false);
        assert.equal(fs.existsSync(details), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
