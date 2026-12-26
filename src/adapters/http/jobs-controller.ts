import { Request, Response } from 'express';
import { pipelineAppService } from '../../application/pipeline-app.service';
import { mediaAppService } from '../../application/media-app.service';
import { jobStore } from '../../infrastructure/persistence/job-store';
import { jobProgressBus, type JobProgressEvent } from '../../infrastructure/persistence/job-progress-bus';
import { getRequestLogger } from '../../middleware/request-context';
import { PipelineJobRequest } from '../../shared/contracts/job.contract';
import { getJobOrThrow } from './api-helpers';

export function redactJobDetails(value: string | undefined | null): string | null {
    if (!value) return null;
    return value
        .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
        .replace(/(api[_-]?key|authorization|token|secret|password)\s*[:=]\s*([^\s,;]+)/gi, '$1=[REDACTED]');
}

export const getJobStatus = (req: Request, res: Response) => {
    const job = getJobOrThrow(String(req.params.jobId), (id) => jobStore.get(id));
    res.json({ success: true, data: mediaAppService.buildJobResponse(job, req) });
};

export const getJobLogs = (req: Request, res: Response) => {
    const job = getJobOrThrow(String(req.params.jobId), (id) => jobStore.get(id));
    res.json({
        success: true,
        data: {
            jobId: job.id,
            status: job.status,
            phase: job.phase,
            stage: job.stage,
            message: job.message,
            error: job.error || null,
            errorDetails: redactJobDetails(job.errorDetails),
            retryCount: job.retryCount,
            updatedAt: new Date(job.updatedAt).toISOString(),
        },
    });
};

export const listJobs = (req: Request, res: Response) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const page = Number(req.query.page) || 1;
    const pageSize = Number(req.query.pageSize) || 20;
    const filteredJobs = jobStore
        .all()
        .filter((job) => !status || job.status === status)
        .sort((left, right) => right.updatedAt - left.updatedAt)
        .map((job) => mediaAppService.buildJobResponse(job, req));
    const total = filteredJobs.length;
    const start = (page - 1) * pageSize;
    const jobs = filteredJobs.slice(start, start + pageSize);
    const counts = jobStore.all().reduce<Record<string, number>>((summary, job) => {
        summary[job.status] = (summary[job.status] || 0) + 1;
        return summary;
    }, {});
    res.json({
        success: true,
        data: jobs,
        meta: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
            counts,
        },
    });
};

export const streamJobEvents = (req: Request, res: Response) => {
    const jobId = String(req.params.jobId);
    if (!jobStore.get(jobId)) {
        res.status(404).json({ success: false, error: 'Job not found.' });
        return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('retry: 3000\n\n');

    const seenEvents = new Set<string>();
    const writeEvent = (event: JobProgressEvent) => {
        const signature = [event.timestamp, event.status, event.phase, event.stage, event.progress, event.message].join('|');
        if (seenEvents.has(signature)) return;
        seenEvents.add(signature);
        res.write(`event: job-progress\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const unsubscribe = jobProgressBus.subscribe(jobId, writeEvent);
    // Subscribe first, then replay persisted progress. Any event published in
    // the small interval is de-duplicated against the replay by signature.
    const latest = jobStore.get(jobId);
    if (latest?.progressEvents?.length) {
        for (const event of latest.progressEvents) writeEvent(event);
    } else if (latest) {
        writeEvent({
            jobId: latest.id,
            status: latest.status,
            phase: latest.phase,
            stage: latest.stage,
            progress: latest.progress,
            message: latest.message,
            timestamp: new Date(latest.updatedAt || Date.now()).toISOString(),
        });
    }
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15_000);
    req.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
    });
};

export const confirmJobRender = async (req: Request, res: Response) => {
    const result = await pipelineAppService.continueJobToRender(String(req.params.jobId));
    res.json({
        success: true,
        data: result,
        message: result.alreadyQueued ? 'Render is already queued or running.' : 'Render queued.',
    });
};

export const cancelJobController = async (req: Request, res: Response) => {
    const result = await pipelineAppService.cancelJob(String(req.params.jobId));
    res.json({
        success: true,
        data: result,
        message: result.completed
            ? 'Job cancelled.'
            : 'Cancellation requested. The job will stop after the current safe checkpoint.',
    });
};

export const retryJobController = async (req: Request, res: Response) => {
    const result = await pipelineAppService.retryJob(String(req.params.jobId));
    const message = result.alreadyQueued
        ? 'Retry is already queued or running.'
        : result.mode === 'review'
          ? 'Job restored to the review stage.'
          : result.mode === 'render'
            ? 'Render retry queued.'
            : 'Generation retry queued.';
    res.json({ success: true, data: result, message });
};

export const startJobController = async (req: Request, res: Response) => {
    const logger = getRequestLogger(res);
    const request = req.body as PipelineJobRequest;
    const result = await pipelineAppService.createJob(request);
    logger.info('job.created', {
        jobId: result.jobId,
        orientation: request.orientation,
        publicId: result.publicId,
        skipReview: !!request.skipReview,
        title: request.title,
    });
    res.status(202).json({ success: true, data: { ...result, ...mediaAppService.buildJobLinks(result.jobId, req) } });
};
