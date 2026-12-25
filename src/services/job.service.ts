import * as fs from 'fs';
import * as path from 'path';
import { generateVideo } from '../video-generator';
import { DEFAULT_VOICE_CONFIG } from '../lib/voice-generator';
import { retryVoiceForJob } from '../agentic/production/voice-retry.service';
import type { VoiceStatus } from '../shared/contracts/production.contract';
import { describeValidation, validateFinalVideo } from '../agentic/production/final-output.service';
import { finishStage, loadProductionState, saveProductionState } from '../agentic/production/production-state';
import { renderJobVideo } from '../renderers';
import { JobPhase, JobRequestOptions, JobStage, JobStatus } from '../shared/contracts/job.contract';
import { resolveProjectPath } from '../shared/runtime/paths';
import { jobStore } from '../infrastructure/persistence/job-store';
import { resolveJobStorage } from '../infrastructure/persistence/job-storage-resolver';
import { findVideoFile, sanitizeFolderTitle } from './video.service';
import { DEFAULT_FALLBACK_VIDEO, MAX_CONCURRENT_JOBS } from '../constants/config';
import { ConflictError, NotFoundError } from '../lib/errors';
import { appLogger } from '../lib/logger';
import { JOB_CANCELLATION_MESSAGE, isJobCancellationError } from '../lib/job-cancellation';

const schedulerLogger = appLogger.child({ component: 'job-service' });

type QueuePhase = 'generate' | 'render';
type RetryMode = 'generate' | 'review' | 'render';

interface JobTask {
    execute: () => Promise<void>;
    jobId: string;
    phase: QueuePhase;
    queuedMessage: string;
}

const pendingTasks: JobTask[] = [];
const queuedTaskKeys = new Set<string>();
const activeTaskKeys = new Set<string>();
let activeTaskCount = 0;

function buildTaskKey(jobId: string, phase: QueuePhase): string {
    return `${jobId}:${phase}`;
}

function buildErrorDetails(error: unknown): string {
    const unsafe = error as {
        stack?: string;
        stderr?: { toString(): string };
        stdout?: { toString(): string };
    };
    const parts = [unsafe?.stack || String(error)];

    if (unsafe?.stderr) {
        parts.push(`STDERR:\n${unsafe.stderr.toString()}`);
    }

    if (unsafe?.stdout) {
        parts.push(`STDOUT:\n${unsafe.stdout.toString()}`);
    }

    return parts.filter(Boolean).join('\n\n');
}

function isTerminalStatus(status: JobStatus['status']): boolean {
    return status === 'completed' || status === 'failed' || status === 'cancelled';
}

function inferActivePhase(job: JobStatus): JobPhase {
    return job.phase === 'completed' ? 'render' : job.phase;
}

function stageForGeneratorStep(step: string): JobStage {
    switch (step.toLowerCase()) {
        case 'init':
        case 'validate': return 'planning';
        case 'parse': return 'scenes';
        case 'visuals': return 'media';
        case 'audio': return 'audio';
        case 'prepare': return 'assembly';
        case 'metadata':
        case 'complete': return 'verification';
        default: return 'planning';
    }
}

function getJobOrThrow(jobId: string): JobStatus {
    const job = jobStore.get(jobId);
    if (!job) {
        throw new NotFoundError('Job not found.');
    }

    return job;
}

function getStoredRequest(jobId: string): NonNullable<JobStatus['request']> {
    const job = getJobOrThrow(jobId);
    if (!job.request) {
        throw new ConflictError(
            'This job does not have a stored request snapshot and cannot be retried automatically.',
        );
    }

    return job.request;
}

function ensurePublicId(jobId: string): string {
    const job = getJobOrThrow(jobId);
    if (job.publicId) {
        return job.publicId;
    }

    const title = job.request?.title || job.title || 'video';
    const slug = sanitizeFolderTitle(title) || 'video';
    const publicId = `${slug}_${Date.now()}`;
    jobStore.set(jobId, { publicId });
    return publicId;
}

function getOutputDir(jobId: string): string {
    const job = getJobOrThrow(jobId);
    if (job.outputPath) {
        return path.dirname(job.outputPath);
    }

    if (!job.publicId) ensurePublicId(jobId);
    return resolveJobStorage(jobId).outputDir;
}

function hasSceneData(jobId: string): boolean {
    return fs.existsSync(path.join(getOutputDir(jobId), 'scene-data.json'));
}

function isCancelRequested(jobId: string): boolean {
    const job = jobStore.get(jobId);
    return job?.cancelRequested === true;
}

function assertNotCancelled(jobId: string, message = JOB_CANCELLATION_MESSAGE): void {
    if (isCancelRequested(jobId)) {
        throw new Error(message);
    }
}

function markJobCancelled(jobId: string, message: string, phase?: JobPhase): void {
    const existing = jobStore.get(jobId);
    jobStore.set(jobId, {
        status: 'cancelled',
        phase: phase || (existing ? inferActivePhase(existing) : 'generate'),
        progress: existing?.progress ?? 0,
        message,
        cancelRequested: false,
        error: undefined,
        errorDetails: undefined,
        endTime: Date.now(),
    });
}

function markJobFailed(jobId: string, message: string, error: unknown, phase?: JobPhase): void {
    if (isJobCancellationError(error) || (error instanceof Error && error.message === JOB_CANCELLATION_MESSAGE)) {
        markJobCancelled(jobId, 'Job cancelled before completion.', phase);
        return;
    }

    const normalized = error instanceof Error ? error : new Error(String(error));
    const existing = jobStore.get(jobId);
    jobStore.set(jobId, {
        status: 'failed',
        phase: phase || (existing ? inferActivePhase(existing) : 'generate'),
        progress: existing?.progress ?? 100,
        message,
        error: normalized.message || 'Unknown server error.',
        errorDetails: buildErrorDetails(error),
        cancelRequested: false,
        endTime: Date.now(),
    });
}

function refreshPendingMessages(): void {
    pendingTasks.forEach((task, index) => {
        const job = jobStore.get(task.jobId);
        if (
            !job ||
            isTerminalStatus(job.status) ||
            job.status === 'awaiting_review' ||
            job.status === 'cancelling' ||
            job.cancelRequested
        ) {
            return;
        }

        jobStore.set(task.jobId, {
            status: 'pending',
            phase: task.phase === 'render' ? 'render' : 'generate',
            stage: 'queued',
            progress: job.progress > 0 ? job.progress : 0,
            message:
                index === 0 && activeTaskCount < MAX_CONCURRENT_JOBS
                    ? task.queuedMessage
                    : `${task.queuedMessage} Position ${index + 1} in queue.`,
        });
    });
}

function drainQueue(): void {
    while (activeTaskCount < MAX_CONCURRENT_JOBS && pendingTasks.length > 0) {
        const task = pendingTasks.shift()!;
        const taskKey = buildTaskKey(task.jobId, task.phase);

        queuedTaskKeys.delete(taskKey);
        activeTaskKeys.add(taskKey);
        activeTaskCount += 1;

        schedulerLogger.info('job.task.started', {
            jobId: task.jobId,
            phase: task.phase,
            activeTaskCount,
            queuedTasks: pendingTasks.length,
        });

        void task
            .execute()
            .catch((error) => {
                schedulerLogger.error(
                    'job.task.crashed',
                    {
                        jobId: task.jobId,
                        phase: task.phase,
                    },
                    error,
                );
            })
            .finally(() => {
                activeTaskKeys.delete(taskKey);
                activeTaskCount -= 1;

                schedulerLogger.info('job.task.finished', {
                    jobId: task.jobId,
                    phase: task.phase,
                    activeTaskCount,
                    queuedTasks: pendingTasks.length,
                });

                refreshPendingMessages();
                drainQueue();
            });
    }

    refreshPendingMessages();
}

function enqueueTask(task: JobTask): boolean {
    const taskKey = buildTaskKey(task.jobId, task.phase);
    if (queuedTaskKeys.has(taskKey) || activeTaskKeys.has(taskKey)) {
        return false;
    }

    pendingTasks.push(task);
    queuedTaskKeys.add(taskKey);
    refreshPendingMessages();
    drainQueue();
    return true;
}

function removePendingTask(jobId: string, phase?: QueuePhase): boolean {
    let removed = false;

    for (let index = pendingTasks.length - 1; index >= 0; index -= 1) {
        const task = pendingTasks[index];
        if (task.jobId !== jobId || (phase && task.phase !== phase)) {
            continue;
        }

        pendingTasks.splice(index, 1);
        queuedTaskKeys.delete(buildTaskKey(task.jobId, task.phase));
        removed = true;
    }

    if (removed) {
        refreshPendingMessages();
    }

    return removed;
}

function hasQueuedOrActiveTask(jobId: string, phase: QueuePhase): boolean {
    const taskKey = buildTaskKey(jobId, phase);
    return queuedTaskKeys.has(taskKey) || activeTaskKeys.has(taskKey);
}

function hasActiveTask(jobId: string, phase: QueuePhase): boolean {
    return activeTaskKeys.has(buildTaskKey(jobId, phase));
}

async function runRenderPipeline(jobId: string, outputDir: string): Promise<void> {
    assertNotCancelled(jobId);
    jobStore.set(jobId, {
        status: 'processing',
        phase: 'render',
        stage: 'render',
        progress: 75,
        message: 'Rendering final MP4.',
    });

    const opts = getStoredRequest(jobId).options ?? {};
    await renderJobVideo({
        outputDir,
        options: opts,
        shouldCancel: () => isCancelRequested(jobId),
        exportCaptions: opts.exportCaptions,
        captionCueMode: opts.captionMode === 'word' ? 'word' : 'sentence',
    });

    assertNotCancelled(jobId);
    const finalVideo = findVideoFile(outputDir);
    if (!finalVideo) {
        jobStore.set(jobId, {
            status: 'failed',
            phase: 'render',
            stage: 'verification',
            progress: 100,
            message: 'Render finished without a final MP4.',
            error: 'No final video file found.',
            errorDetails: `The Remotion process completed but output directory ${outputDir} is missing the MP4 file.`,
            cancelRequested: false,
            endTime: Date.now(),
        });
        return;
    }

    // A file on disk is not a video: ffmpeg/Remotion can exit 0 with a
    // truncated or stream-less container. Gate `completed` on ffprobe.
    const finalPath = path.join(outputDir, finalVideo);
    const voiceStatus = readVoiceStatus(outputDir);
    const validation = validateFinalVideo(finalPath, {
        orientation: opts.orientation as 'portrait' | 'landscape' | 'square' | undefined,
        expectAudio: voiceStatus === 'completed' ? true : undefined,
    });
    const summary = describeValidation(validation);

    const production = loadProductionState(outputDir, jobId);
    finishStage(production, 'render', 'completed');
    finishStage(production, 'final_validation', validation.ok ? 'completed' : 'failed', {
        message: summary,
        error: validation.ok ? undefined : summary,
    });
    saveProductionState(outputDir, production);

    if (!validation.ok) {
        jobStore.set(jobId, {
            status: 'failed',
            phase: 'render',
            stage: 'verification',
            progress: 100,
            message: 'Render produced an unusable video.',
            error: 'Final output validation failed.',
            errorDetails: summary,
            outputValidation: { ok: false, summary },
            cancelRequested: false,
            endTime: Date.now(),
        });
        return;
    }

    jobStore.set(jobId, {
        status: 'completed',
        phase: 'completed',
        stage: 'completed',
        progress: 100,
        message:
            voiceStatus === 'unavailable'
                ? 'Video ready (silent — no voice engine available).'
                : 'Video ready for playback and download.',
        outputPath: finalPath,
        outputValidation: { ok: true, summary },
        cancelRequested: false,
        endTime: Date.now(),
    });
}

/**
 * Voice outcome for the render gate. `scene-data.json` is written by the
 * generator for this exact job, so it is more trustworthy than job state that
 * later stages overwrite.
 */
function readVoiceStatus(outputDir: string): JobStatus['voiceStatus'] {
    try {
        const dataPath = path.join(outputDir, 'scene-data.json');
        if (!fs.existsSync(dataPath)) return undefined;
        const parsed = JSON.parse(fs.readFileSync(dataPath, 'utf-8')) as { voiceStatus?: JobStatus['voiceStatus'] };
        return parsed.voiceStatus;
    } catch {
        return undefined;
    }
}

async function runGenerationPipeline(
    jobId: string,
    outputDir: string,
    request: NonNullable<JobStatus['request']>,
): Promise<void> {
    const { title, script, options } = request;
    assertNotCancelled(jobId);
    jobStore.set(jobId, {
        status: 'processing',
        phase: 'generate',
        stage: 'planning',
        progress: 5,
        message: 'Generating assets and voiceover.',
    });

    const result = await generateVideo(script, outputDir, {
        title,
        jobId,
        orientation: options.orientation,
        language: options.language,
        voice: options.voice,
        showText: options.showText,
        textConfig: options.textConfig,
        defaultVideo: options.defaultVideo || DEFAULT_FALLBACK_VIDEO,
        backgroundMusic: options.backgroundMusic,
        musicVolume: options.musicVolume,
        personalAudio: options.personalAudio,
        shouldCancel: () => isCancelRequested(jobId),
        onProgress: (step: string, percent: number, message: string) => {
            assertNotCancelled(jobId);
            jobStore.set(jobId, {
                status: 'processing',
                phase: 'generate',
                stage: stageForGeneratorStep(step),
                progress: 5 + Math.round((percent / 100) * 60),
                message: `${step}: ${message}`,
            });
        },
    });

    if (!result.success) {
        if (isCancelRequested(jobId) || result.error === JOB_CANCELLATION_MESSAGE) {
            markJobCancelled(jobId, 'Job cancelled while generating assets.', 'generate');
            return;
        }

        jobStore.set(jobId, {
            status: 'failed',
            phase: 'generate',
            stage: 'verification',
            progress: 100,
            message: 'Generation failed before render.',
            error: result.error || 'Unknown generation error.',
            errorDetails:
                (result as { errorDetails?: string }).errorDetails || result.error || 'Unknown generation error.',
            cancelRequested: false,
            endTime: Date.now(),
        });
        return;
    }

    assertNotCancelled(jobId);
    jobStore.set(jobId, { voiceStatus: result.voiceStatus });
    if (!options.skipReview) {
        jobStore.set(jobId, {
            status: 'awaiting_review',
            phase: 'review',
            progress: 70,
            message:
                result.voiceStatus === 'unavailable'
                    ? 'Assets prepared without narration (no voice engine). Awaiting your review.'
                    : 'Assets prepared. Awaiting your review in the Timeline Editor.',
            cancelRequested: false,
            endTime: undefined,
        });
        return;
    }

    await runRenderPipeline(jobId, outputDir);
}

function queueGeneration(jobId: string, options: { incrementRetry?: boolean; resetStartTime?: boolean } = {}): void {
    if (hasQueuedOrActiveTask(jobId, 'generate')) {
        throw new ConflictError('A generation task is already queued for this job.');
    }

    const job = getJobOrThrow(jobId);
    const request = getStoredRequest(jobId);
    const outputDir = getOutputDir(jobId);
    fs.mkdirSync(outputDir, { recursive: true });

    jobStore.set(jobId, {
        title: request.title,
        publicId: ensurePublicId(jobId),
        status: 'pending',
        phase: 'generate',
        stage: 'queued',
        progress: 0,
        message: 'Queued for asset generation.',
        outputPath: undefined,
        error: undefined,
        errorDetails: undefined,
        cancelRequested: false,
        endTime: undefined,
        retryCount: options.incrementRetry ? job.retryCount + 1 : job.retryCount,
        startTime: options.resetStartTime ? Date.now() : job.startTime,
    });

    enqueueTask({
        jobId,
        phase: 'generate',
        queuedMessage: 'Queued for asset generation.',
        execute: async () => {
            try {
                await runGenerationPipeline(jobId, outputDir, request);
            } catch (error) {
                markJobFailed(jobId, 'A fatal error occurred while processing the job.', error, 'generate');
            }
        },
    });
}

export async function createAndRunJob(
    jobId: string,
    publicId: string,
    title: string,
    script: string,
    options: JobRequestOptions,
) {
    jobStore.set(jobId, {
        title,
        publicId,
        status: 'pending',
        phase: 'generate',
        stage: 'queued',
        progress: 0,
        message: 'Queued for processing.',
        cancelRequested: false,
        retryCount: 0,
        request: {
            title,
            script,
            options,
        },
    });

    queueGeneration(jobId);
}

export function registerJobForRender(
    jobId: string,
    publicId: string,
    title: string,
    script: string,
    options: JobRequestOptions,
) {
    const outputDir = resolveProjectPath('output', publicId);
    if (!fs.existsSync(path.join(outputDir, 'scene-data.json'))) {
        throw new ConflictError('Scene data is missing, so rendering cannot continue.');
    }

    jobStore.set(jobId, {
        title,
        publicId,
        status: 'awaiting_review',
        phase: 'review',
        stage: 'verification',
        progress: 70,
        message: 'Assets restored. Ready to render.',
        cancelRequested: false,
        retryCount: 0,
        error: undefined,
        errorDetails: undefined,
        endTime: undefined,
        outputPath: undefined,
        request: {
            title,
            script,
            options,
        },
    });
}

export async function continueJobToRender(
    jobId: string,
    options: { allowRecovery?: boolean; incrementRetry?: boolean } = {},
): Promise<{ alreadyQueued: boolean; mode: RetryMode }> {
    if (hasQueuedOrActiveTask(jobId, 'render')) {
        return { alreadyQueued: true, mode: 'render' };
    }

    const job = getJobOrThrow(jobId);
    const canRecover =
        options.allowRecovery === true &&
        (job.status === 'failed' || job.status === 'cancelled') &&
        job.phase === 'render';
    if (job.status !== 'awaiting_review' && !canRecover) {
        throw new ConflictError('Job is not ready to render.');
    }

    const outputDir = getOutputDir(jobId);
    if (!fs.existsSync(path.join(outputDir, 'scene-data.json'))) {
        throw new ConflictError('Scene data is missing, so rendering cannot continue.');
    }

    jobStore.set(jobId, {
        status: 'pending',
        phase: 'render',
        stage: 'queued',
        progress: Math.max(job.progress, 70),
        message: 'Queued for final render.',
        error: undefined,
        errorDetails: undefined,
        cancelRequested: false,
        endTime: undefined,
        retryCount: options.incrementRetry ? job.retryCount + 1 : job.retryCount,
        startTime: options.incrementRetry ? Date.now() : job.startTime,
    });

    enqueueTask({
        jobId,
        phase: 'render',
        queuedMessage: 'Queued for final render.',
        execute: async () => {
            try {
                await runRenderPipeline(jobId, outputDir);
            } catch (error) {
                markJobFailed(jobId, 'A fatal error occurred while rendering the job after review.', error, 'render');
            }
        },
    });

    return { alreadyQueued: false, mode: 'render' };
}

/**
 * Re-run ONLY the voice stage for a job whose images already exist, then queue
 * a re-render so the delivered MP4 carries the new narration.
 *
 * This is the recovery path for "the video rendered but the voice failed":
 * images are never regenerated.
 */
export async function retryVoiceOnly(jobId: string): Promise<{
    status: VoiceStatus;
    produced: number;
    expected: number;
    reRenderQueued: boolean;
    message: string;
}> {
    const outputDir = getOutputDir(jobId);
    if (!fs.existsSync(path.join(outputDir, 'scene-data.json'))) {
        throw new ConflictError('Scene data is missing, so the voice stage cannot be retried.');
    }

    const opts = getStoredRequest(jobId).options ?? {};
    const result = await retryVoiceForJob(outputDir, {
        ...DEFAULT_VOICE_CONFIG,
        voice: opts.voice || DEFAULT_VOICE_CONFIG.voice,
        language: opts.language,
    });

    jobStore.set(jobId, { voiceStatus: result.status });

    if (!result.ok) {
        const message =
            result.status === 'unavailable'
                ? 'No voice engine is available on this machine; the existing audio was kept.'
                : 'Voice retry produced no audio.';
        jobStore.set(jobId, { message });
        return { status: result.status, produced: 0, expected: result.expected, reRenderQueued: false, message };
    }

    jobStore.set(jobId, {
        status: 'awaiting_review',
        phase: 'review',
        stage: 'verification',
        progress: Math.max(70, 70),
        message: `Voice regenerated for ${result.produced}/${result.expected} scene(s). Re-rendering.`,
        error: undefined,
        errorDetails: undefined,
        endTime: undefined,
    });
    const queued = await continueJobToRender(jobId, { allowRecovery: true });

    return {
        status: result.status,
        produced: result.produced,
        expected: result.expected,
        reRenderQueued: !queued.alreadyQueued,
        message: queued.alreadyQueued
            ? 'Voice regenerated; a render was already in progress.'
            : 'Voice regenerated; re-render queued.',
    };
}

export async function cancelJob(jobId: string): Promise<{ completed: boolean; pending: boolean }> {
    const job = getJobOrThrow(jobId);
    if (isTerminalStatus(job.status)) {
        throw new ConflictError('Only active or reviewable jobs can be cancelled.');
    }

    const phase = inferActivePhase(job);
    const removedQueuedGeneration = removePendingTask(jobId, 'generate');
    const removedQueuedRender = removePendingTask(jobId, 'render');

    if (removedQueuedGeneration || removedQueuedRender) {
        markJobCancelled(jobId, 'Job cancelled before queued work started.', phase);
        return { completed: true, pending: false };
    }

    if (job.status === 'awaiting_review') {
        markJobCancelled(jobId, 'Job cancelled from the review stage.', 'review');
        return { completed: true, pending: false };
    }

    if (hasActiveTask(jobId, 'generate') || hasActiveTask(jobId, 'render') || job.status === 'processing') {
        jobStore.set(jobId, {
            status: 'cancelling',
            phase,
            cancelRequested: true,
            message:
                phase === 'render'
                    ? 'Cancellation requested. Rendering will stop after the current safe checkpoint.'
                    : 'Cancellation requested. Generation will stop after the current safe checkpoint.',
            endTime: undefined,
        });
        return { completed: false, pending: false };
    }

    markJobCancelled(jobId, 'Job cancelled.', phase);
    return { completed: true, pending: job.status === 'pending' };
}

export async function retryJob(jobId: string): Promise<{ alreadyQueued: boolean; mode: RetryMode }> {
    const job = getJobOrThrow(jobId);
    if (job.status !== 'failed' && job.status !== 'cancelled') {
        throw new ConflictError('Only failed or cancelled jobs can be retried.');
    }

    getStoredRequest(jobId);

    if (job.phase === 'review' && hasSceneData(jobId)) {
        jobStore.set(jobId, {
            status: 'awaiting_review',
            phase: 'review',
            stage: 'verification',
            progress: 70,
            message: 'Assets restored. Review the timeline and confirm render when ready.',
            error: undefined,
            errorDetails: undefined,
            cancelRequested: false,
            endTime: undefined,
            retryCount: job.retryCount + 1,
            startTime: Date.now(),
        });
        return { alreadyQueued: false, mode: 'review' };
    }

    if (job.phase === 'render' && hasSceneData(jobId)) {
        return continueJobToRender(jobId, {
            allowRecovery: true,
            incrementRetry: true,
        });
    }

    queueGeneration(jobId, {
        incrementRetry: true,
        resetStartTime: true,
    });
    return { alreadyQueued: false, mode: 'generate' };
}

/**
 * Re-queue persisted work after a process restart. JobStore marks interrupted
 * work as pending; this bridge reconnects it to the in-memory worker queue.
 */
function recoverPersistedJobs(): void {
    for (const job of jobStore.all()) {
        if (job.status !== 'pending' || !job.request) continue;

        try {
            if (job.phase === 'render' && hasSceneData(job.id)) {
                jobStore.set(job.id, {
                    status: 'awaiting_review',
                    phase: 'review',
                    stage: 'verification',
                    progress: Math.max(job.progress, 70),
                    message: 'Recovered assets. Final render has been re-queued.',
                    error: undefined,
                    cancelRequested: false,
                });
                void continueJobToRender(job.id).catch((error) => {
                    markJobFailed(job.id, 'Unable to recover the render after application restart.', error, 'render');
                });
            } else {
                queueGeneration(job.id);
            }
        } catch (error) {
            markJobFailed(job.id, 'Unable to recover the job after application restart.', error, job.phase);
        }
    }
}

recoverPersistedJobs();
