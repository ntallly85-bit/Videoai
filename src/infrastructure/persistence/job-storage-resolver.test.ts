import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { jobStore } from './job-store.js';
import { resolveJobStorage } from './job-storage-resolver.js';

test('resolver keeps jobId and publicId distinct for legacy jobs', () => {
    const get = mock.method(jobStore, 'get', () => ({
        id: 'job-123',
        publicId: 'published-video',
        status: 'completed' as const,
        phase: 'completed' as const,
        progress: 100,
        message: 'done',
        startTime: 1,
        updatedAt: 1,
        cancelRequested: false,
        retryCount: 0,
    }));

    try {
        const resolved = resolveJobStorage('job-123');
        assert.equal(resolved.jobId, 'job-123');
        assert.equal(resolved.publicId, 'published-video');
        assert.match(resolved.outputDir, /output[\\/]published-video$/);
        assert.match(resolved.sceneDataPath, /scene-data\.json$/);
        assert.match(resolved.metadataFile, /scene-data\.json$/);
        assert.match(resolved.renderDir, /output[\\/]published-video$/);
    } finally {
        get.mock.restore();
    }
});

test('resolver falls back to the job reference for unknown agentic jobs', () => {
    const get = mock.method(jobStore, 'get', () => undefined);
    try {
        const resolved = resolveJobStorage('agentic-456');
        assert.equal(resolved.jobId, 'agentic-456');
        assert.equal(resolved.publicId, 'agentic-456');
        assert.match(resolved.workspaceDir, /workspace[\\/]jobs[\\/]agentic-456$/);
        assert.match(resolved.planPath, /plan\.json$/);
    } finally {
        get.mock.restore();
    }
});

test('resolver rejects traversal in a job reference before touching storage', () => {
    assert.throws(() => resolveJobStorage('../outside'), /Path traversal is not allowed/);
});
