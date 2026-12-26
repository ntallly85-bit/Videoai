import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { JobStore } from './job-store.js';

test('JobStore persists and reloads a phase checkpoint atomically', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-jobs-'));
    const file = path.join(dir, 'jobs.json');
    const first = new JobStore(file);
    first.set('job-1', { status: 'processing', phase: 'generate', message: 'running' });
    first.saveCheckpoint('job-1', { phase: 'render', savedAt: 123, artifactPaths: ['workspace/jobs/job-1/render/final.mp4'], artifactFingerprint: 'abc' });
    first.set('job-1', { videoMetadata: { durationSeconds: 8.25, width: 720, height: 1280, hasAudio: false, videoCodec: 'h264' } });
    const second = new JobStore(file);
    const loaded = second.get('job-1');
    assert.equal(loaded?.checkpoint?.phase, 'render');
    assert.deepEqual(loaded?.checkpoint?.artifactPaths, ['workspace/jobs/job-1/render/final.mp4']);
    assert.equal(loaded?.checkpoint?.artifactFingerprint, 'abc');
    assert.deepEqual(loaded?.videoMetadata, { durationSeconds: 8.25, width: 720, height: 1280, hasAudio: false, videoCodec: 'h264' });
    fs.rmSync(dir, { recursive: true, force: true });
});
