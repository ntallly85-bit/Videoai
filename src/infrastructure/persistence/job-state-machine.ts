import type { JobState } from '../../shared/contracts/job.contract.js';

export type JobEvent = 'start' | 'review-required' | 'confirm' | 'complete' | 'cancel' | 'checkpoint' | 'error' | 'retry';

const transitions: Record<JobState, Partial<Record<JobEvent, JobState>>> = {
    pending: { start: 'processing', cancel: 'cancelled' },
    processing: { 'review-required': 'awaiting_review', complete: 'completed', cancel: 'cancelling', error: 'failed', checkpoint: 'processing' },
    awaiting_review: { confirm: 'processing', cancel: 'cancelled', retry: 'pending' },
    cancelling: { checkpoint: 'cancelled', error: 'cancelled' },
    failed: { retry: 'pending' },
    cancelled: { retry: 'pending' },
    completed: {},
};

export function nextJobState(current: JobState, event: JobEvent): JobState {
    const next = transitions[current][event];
    if (!next) throw new Error(`Illegal job transition: ${current} + ${event}`);
    return next;
}

export function canTransitionJob(current: JobState, event: JobEvent): boolean {
    return Boolean(transitions[current][event]);
}
