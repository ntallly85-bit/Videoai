import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { VideoLibraryStore } from './video-library-store';
import { JobStatus } from '../../shared/contracts/job.contract';

function createJob(overrides: Partial<JobStatus> = {}): JobStatus {
    const now = Date.now();
    return {
        id: 'job_library_test',
        title: 'اختبار المكتبة',
        publicId: 'library_test_video',
        status: 'processing',
        phase: 'generate',
        stage: 'media',
        progress: 35,
        message: 'Fetching visuals',
        startTime: now,
        updatedAt: now,
        cancelRequested: false,
        retryCount: 0,
        request: {
            title: 'اختبار المكتبة',
            script: 'سيناريو اختباري محفوظ حتى عند غياب ملف الفيديو.',
            options: {
                orientation: 'portrait',
                language: 'arabic',
                showText: true,
                backgroundMusic: '',
            },
        },
        ...overrides,
    };
}

test('VideoLibraryStore persists one linked entry per job even when the video file is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-library-'));
    const file = path.join(dir, 'video-library.json');
    try {
        const first = new VideoLibraryStore(file);
        first.upsertJob(createJob());
        first.upsertJob(createJob({ progress: 55, updatedAt: Date.now() + 1 }));

        const restored = new VideoLibraryStore(file);
        const entries = restored.all();
        assert.equal(entries.length, 1);
        assert.equal(entries[0].jobId, 'job_library_test');
        assert.equal(entries[0].status, 'processing');
        assert.equal(entries[0].progress, 55);
        assert.equal(entries[0].fileAvailable, false);
        assert.equal(entries[0].script, 'سيناريو اختباري محفوظ حتى عند غياب ملف الفيديو.');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
