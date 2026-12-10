import { EventEmitter } from 'node:events';
import type { JobPhase, JobStage, JobState, JobStatus } from '../../shared/contracts/job.contract';

export type JobProgressEvent = {
    jobId: string;
    status: JobState;
    phase: JobPhase;
    stage?: JobStage;
    progress: number;
    message?: string;
    timestamp: string;
};

type Listener = (event: JobProgressEvent) => void;

class JobProgressBus {
    private readonly emitter = new EventEmitter();
    private readonly latest = new Map<string, JobProgressEvent>();

    publish(job: JobStatus): JobProgressEvent {
        const event: JobProgressEvent = {
            jobId: job.id,
            status: job.status,
            phase: job.phase,
            stage: job.stage,
            progress: job.progress,
            message: job.message,
            timestamp: new Date(job.updatedAt || Date.now()).toISOString(),
        };
        this.latest.set(job.id, event);
        this.emitter.emit(job.id, event);
        return event;
    }

    subscribe(jobId: string, listener: Listener): () => void {
        this.emitter.on(jobId, listener);
        return () => this.emitter.off(jobId, listener);
    }

    getLatest(jobId: string): JobProgressEvent | undefined {
        return this.latest.get(jobId);
    }
}

export const jobProgressBus = new JobProgressBus();
