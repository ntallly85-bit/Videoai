import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobProgressBus } from './job-progress-bus.js';

test('job progress bus publishes typed events and supports unsubscribe', () => {
    const events: string[] = [];
    const unsubscribe = jobProgressBus.subscribe('job_progress_test', (event) => {
        events.push(`${event.phase}:${event.progress}`);
    });

    jobProgressBus.publish({
        id: 'job_progress_test',
        status: 'processing',
        phase: 'render',
        stage: 'render',
        progress: 75,
        message: 'Rendering',
        startTime: 1,
        updatedAt: 2,
        cancelRequested: false,
        retryCount: 0,
    });
    assert.deepEqual(events, ['render:75']);
    assert.equal(jobProgressBus.getLatest('job_progress_test')?.progress, 75);

    unsubscribe();
    jobProgressBus.publish({
        id: 'job_progress_test',
        status: 'completed',
        phase: 'completed',
        stage: 'completed',
        progress: 100,
        message: 'Done',
        startTime: 1,
        updatedAt: 3,
        cancelRequested: false,
        retryCount: 0,
    });
    assert.deepEqual(events, ['render:75']);
});
