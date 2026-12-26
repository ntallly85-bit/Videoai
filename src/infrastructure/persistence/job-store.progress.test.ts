import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { JobStore } from './job-store.js';

test('progress snapshots persist across JobStore restart and remain bounded', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-job-progress-'));
    const file = path.join(root, 'jobs.json');
    try {
        const first = new JobStore(file);
        first.set('job-persisted', {
            status: 'processing', phase: 'generate', stage: 'scenes', progress: 20,
            message: 'Scenes started', startTime: 1, request: {
                title: 'Test', script: 'This is a source script long enough for persistence.',
                options: { orientation: 'portrait', language: 'en', showText: true, backgroundMusic: '' },
            },
        });
        for (let progress = 21; progress < 90; progress++) {
            first.set('job-persisted', { progress, message: `progress ${progress}` });
        }
        const second = new JobStore(file);
        const restored = second.get('job-persisted');
        assert.ok(restored);
        assert.equal(restored.progress, 89);
        assert.equal(restored.progressEvents?.length, 50);
        assert.equal(restored.progressEvents?.[0].message, 'progress 40');
        assert.equal(restored.progressEvents?.at(-1)?.progress, 89);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
