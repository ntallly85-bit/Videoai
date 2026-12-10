import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransitionJob, nextJobState } from './job-state-machine.js';

test('job state machine accepts the supported lifecycle', () => {
    assert.equal(nextJobState('pending', 'start'), 'processing');
    assert.equal(nextJobState('processing', 'review-required'), 'awaiting_review');
    assert.equal(nextJobState('awaiting_review', 'confirm'), 'processing');
    assert.equal(nextJobState('processing', 'complete'), 'completed');
    assert.equal(nextJobState('failed', 'retry'), 'pending');
});

test('job state machine rejects illegal transitions', () => {
    assert.equal(canTransitionJob('completed', 'retry'), false);
    assert.throws(() => nextJobState('completed', 'retry'), /Illegal job transition/);
    assert.equal(canTransitionJob('processing', 'checkpoint'), true);
});
