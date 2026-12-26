import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeSceneDataFile } from './scene-data-storage.js';

test('scene data writes atomically and leaves valid JSON available to readers', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-scene-write-'));
    try {
        const first = { scenes: [{ voiceoverText: 'first' }] };
        const second = { scenes: [{ voiceoverText: 'second' }] };
        const output = writeSceneDataFile(root, first);
        assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), first);
        writeSceneDataFile(root, second);
        assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), second);
        assert.deepEqual(fs.readdirSync(root), ['scene-data.json']);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
