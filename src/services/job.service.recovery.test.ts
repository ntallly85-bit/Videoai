import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import * as path from 'node:path';
import * as fs from 'node:fs';

const jobId = 'job_recovery_fixture';
const records = new Map<string, any>([[jobId, {
    id: jobId,
    title: 'Recovery fixture',
    publicId: 'recovery_fixture',
    status: 'pending',
    phase: 'generate',
    stage: 'queued',
    progress: 0,
    message: 'Persisted pending work',
    startTime: 1,
    updatedAt: 1,
    retryCount: 0,
    cancelRequested: false,
    request: {
        title: 'Recovery fixture',
        script: 'A local test fixture, never sent to an AI provider.',
        options: { orientation: 'portrait', language: 'english', showText: true, backgroundMusic: '', skipReview: true },
    },
}]]);
const fakeJobStore = {
    all: () => [...records.values()],
    get: (id: string) => records.get(id),
    set: (id: string, patch: Record<string, unknown>) => {
        const updated = { ...(records.get(id) || { id }), ...patch };
        records.set(id, updated);
        return updated;
    },
};
const generateVideo = mock.fn(async () => ({ success: false, error: 'fixture-only failure' }));
const outputDir = path.join(process.cwd(), '.test-state', `job-recovery-${process.pid}-${Date.now()}`);

mock.module('../video-generator', { namedExports: { generateVideo } });
mock.module('../renderers', { namedExports: { renderJobVideo: async () => undefined } });
mock.module('../infrastructure/persistence/job-store', { namedExports: { jobStore: fakeJobStore } });
mock.module('../infrastructure/persistence/job-storage-resolver', {
    namedExports: { resolveJobStorage: () => ({ outputDir }) },
});
mock.module('./video.service', {
    namedExports: {
        findVideoFile: () => null,
        sanitizeFolderTitle: (value: string) => value.toLowerCase().replace(/\s+/g, '_'),
    },
});
mock.module('../constants/config', {
    namedExports: { DEFAULT_FALLBACK_VIDEO: 'fallback.mp4', MAX_CONCURRENT_JOBS: 1 },
});

test('persisted jobs are not scheduled during import and recovery initializes only once', async () => {
    try {
        const service = await import('./job.service.js');
        assert.equal(service.isJobQueueInitialized(), false);
        assert.equal(generateVideo.mock.calls.length, 0);

        service.initializeJobQueue();
        service.initializeJobQueue();
        await new Promise((resolve) => setTimeout(resolve, 25));

        assert.equal(service.isJobQueueInitialized(), true);
        assert.equal(generateVideo.mock.calls.length, 1);
        assert.equal(fakeJobStore.get(jobId)?.status, 'failed');
    } finally {
        fs.rmSync(outputDir, { recursive: true, force: true });
    }
});
