import * as fs from 'fs';
import * as path from 'path';
import {
    JobPhase,
    JobStage,
    JobRequestOptions,
    JobState,
    JobStatus,
    JobTextConfig,
    StoredJobRequest,
    JobCheckpoint,
    JobProgressSnapshot,
} from '../../shared/contracts/job.contract';
import { resolveProjectPath, resolveWorkspacePath } from '../../shared/runtime/paths';
import { jobProgressBus } from './job-progress-bus';
import { nextJobState, type JobEvent } from './job-state-machine';
import { videoLibraryStore } from './video-library-store';

const JOBS_FILE = resolveWorkspacePath('cache', 'jobs.json');

const VALID_JOB_STATES: JobState[] = [
    'pending',
    'processing',
    'awaiting_review',
    'cancelling',
    'cancelled',
    'completed',
    'failed',
];
const VALID_JOB_PHASES: JobPhase[] = ['generate', 'review', 'render', 'completed'];
const VALID_JOB_STAGES: JobStage[] = ['queued', 'planning', 'scenes', 'media', 'audio', 'assembly', 'render', 'verification', 'completed'];
const MAX_PROGRESS_EVENTS = 50;

function isJobState(value: unknown): value is JobState {
    return typeof value === 'string' && VALID_JOB_STATES.includes(value as JobState);
}

function isJobPhase(value: unknown): value is JobPhase {
    return typeof value === 'string' && VALID_JOB_PHASES.includes(value as JobPhase);
}

function isJobStage(value: unknown): value is JobStage {
    return typeof value === 'string' && VALID_JOB_STAGES.includes(value as JobStage);
}

function inferJobStage(raw: Record<string, unknown>, status: JobState, phase: JobPhase): JobStage {
    if (isJobStage(raw.stage)) return raw.stage;
    if (status === 'completed' || phase === 'completed') return 'completed';
    if (status === 'pending') return 'queued';
    if (phase === 'render') return 'render';
    if (phase === 'review') return 'verification';
    const message = typeof raw.message === 'string' ? raw.message.toLowerCase() : '';
    if (message.includes('audio') || message.includes('voice')) return 'audio';
    if (message.includes('visual') || message.includes('video') || message.includes('image')) return 'media';
    if (message.includes('scene') || message.includes('parse')) return 'scenes';
    return 'planning';
}

function normalizeTextConfig(value: unknown): JobTextConfig | undefined {
    if (!value || typeof value !== 'object') {
        return undefined;
    }

    const raw = value as Record<string, unknown>;
    const textConfig: JobTextConfig = {};

    if (typeof raw.color === 'string') {
        textConfig.color = raw.color;
    }
    if (typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)) {
        textConfig.fontSize = raw.fontSize;
    }
    if (raw.position === 'top' || raw.position === 'center' || raw.position === 'bottom') {
        textConfig.position = raw.position;
    }
    if (
        raw.animation === 'fade' ||
        raw.animation === 'slide' ||
        raw.animation === 'zoom' ||
        raw.animation === 'typewriter' ||
        raw.animation === 'pop'
    ) {
        textConfig.animation = raw.animation;
    }
    if (raw.background === 'none' || raw.background === 'box' || raw.background === 'glass') {
        textConfig.background = raw.background;
    }
    if (typeof raw.glow === 'boolean') {
        textConfig.glow = raw.glow;
    }

    return Object.keys(textConfig).length > 0 ? textConfig : undefined;
}

function normalizeRequest(value: unknown): StoredJobRequest | undefined {
    if (!value || typeof value !== 'object') {
        return undefined;
    }

    const raw = value as Record<string, unknown>;
    const optionsValue = raw.options;
    if (
        typeof raw.title !== 'string' ||
        typeof raw.script !== 'string' ||
        !optionsValue ||
        typeof optionsValue !== 'object'
    ) {
        return undefined;
    }

    const options = optionsValue as Record<string, unknown>;
    return {
        title: raw.title,
        script: raw.script,
        options: {
            orientation: options.orientation === 'landscape' ? 'landscape' : 'portrait',
            language:
                typeof options.language === 'string' && options.language.trim().length > 0
                    ? options.language
                    : 'english',
            voice: typeof options.voice === 'string' ? options.voice : undefined,
            showText: options.showText !== false,
            backgroundMusic: typeof options.backgroundMusic === 'string' ? options.backgroundMusic : '',
            personalAudio: typeof options.personalAudio === 'string' ? options.personalAudio : undefined,
            defaultVideo: typeof options.defaultVideo === 'string' ? options.defaultVideo : undefined,
            skipReview: options.skipReview === true,
            textConfig: normalizeTextConfig(options.textConfig),
            projectId: typeof options.projectId === 'string' ? options.projectId : undefined,
            templateId: typeof options.templateId === 'string' ? options.templateId : undefined,
            characterId: typeof options.characterId === 'string' ? options.characterId : undefined,
            channelId: typeof options.channelId === 'string' ? options.channelId : undefined,
    } satisfies JobRequestOptions,
    };
}

function normalizeCheckpoint(value: unknown): JobCheckpoint | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const raw = value as Record<string, unknown>;
    if (!isJobPhase(raw.phase) || typeof raw.savedAt !== 'number' || !Number.isFinite(raw.savedAt)) return undefined;
    const artifactPaths = Array.isArray(raw.artifactPaths) ? raw.artifactPaths.filter((item): item is string => typeof item === 'string').slice(0, 100) : undefined;
    return { phase: raw.phase, stage: isJobStage(raw.stage) ? raw.stage : undefined, savedAt: raw.savedAt, artifactPaths, artifactFingerprint: typeof raw.artifactFingerprint === 'string' ? raw.artifactFingerprint.slice(0, 200) : undefined };
}

function normalizeVideoMetadata(value: unknown): JobStatus['videoMetadata'] {
    if (!value || typeof value !== 'object') return undefined;
    const raw = value as Record<string, unknown>;
    if (
        typeof raw.durationSeconds !== 'number' || !Number.isFinite(raw.durationSeconds) || raw.durationSeconds <= 0 ||
        typeof raw.width !== 'number' || !Number.isInteger(raw.width) || raw.width <= 0 ||
        typeof raw.height !== 'number' || !Number.isInteger(raw.height) || raw.height <= 0
    ) return undefined;
    return {
        durationSeconds: raw.durationSeconds,
        width: raw.width,
        height: raw.height,
        hasAudio: raw.hasAudio === true,
        videoCodec: typeof raw.videoCodec === 'string' ? raw.videoCodec.slice(0, 64) : null,
    };
}

function resolveJobOutputDirs(job: Pick<JobStatus, 'id' | 'publicId' | 'outputPath'>): string[] {
    return [...new Set([
        job.publicId ? resolveProjectPath('output', job.publicId) : '',
        job.id ? resolveProjectPath('output', job.id) : '',
        job.outputPath ? path.dirname(job.outputPath) : '',
        job.id ? resolveProjectPath('workspace', 'jobs', job.id) : '',
    ].filter(Boolean))];
}

function hasSceneData(job: Pick<JobStatus, 'id' | 'publicId' | 'outputPath'>): boolean {
    return resolveJobOutputDirs(job).some((outputDir) => fs.existsSync(path.join(outputDir, 'scene-data.json')));
}

function normalizeProgressEvents(value: unknown, jobId: string): JobProgressSnapshot[] {
    if (!Array.isArray(value)) return [];
    return value.slice(-MAX_PROGRESS_EVENTS).flatMap((entry): JobProgressSnapshot[] => {
        if (!entry || typeof entry !== 'object') return [];
        const raw = entry as Record<string, unknown>;
        if (!isJobState(raw.status) || !isJobPhase(raw.phase)) return [];
        return [{
            jobId,
            status: raw.status,
            phase: raw.phase,
            stage: isJobStage(raw.stage) ? raw.stage : undefined,
            progress: typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? Math.max(0, Math.min(100, raw.progress)) : 0,
            message: typeof raw.message === 'string' ? raw.message.slice(0, 500) : undefined,
            timestamp: typeof raw.timestamp === 'string' && Number.isFinite(Date.parse(raw.timestamp)) ? raw.timestamp : new Date().toISOString(),
        }];
    });
}

function inferJobPhase(raw: Record<string, unknown>, status: JobState): JobPhase {
    if (isJobPhase(raw.phase)) {
        return raw.phase;
    }
    if (status === 'awaiting_review') {
        return 'review';
    }
    if (status === 'completed') {
        return 'completed';
    }

    const publicId = typeof raw.publicId === 'string' ? raw.publicId : undefined;
    const outputPath = typeof raw.outputPath === 'string' ? raw.outputPath : undefined;
    const id = typeof raw.id === 'string' ? raw.id : '';
    return hasSceneData({ id, publicId, outputPath }) ? 'render' : 'generate';
}

function normalizeJobRecord(value: unknown): JobStatus | null {
    if (!value || typeof value !== 'object') {
        return null;
    }

    const raw = value as Record<string, unknown>;
    if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
        return null;
    }

    const status = isJobState(raw.status) ? raw.status : 'pending';
    const startTime = typeof raw.startTime === 'number' && Number.isFinite(raw.startTime) ? raw.startTime : Date.now();
    const updatedAt =
        typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
            ? raw.updatedAt
            : typeof raw.endTime === 'number' && Number.isFinite(raw.endTime)
              ? raw.endTime
              : startTime;

    const phase = inferJobPhase(raw, status);
    return {
        id: raw.id,
        title: typeof raw.title === 'string' ? raw.title : undefined,
        publicId: typeof raw.publicId === 'string' ? raw.publicId : undefined,
        status,
        phase,
        stage: inferJobStage(raw, status, phase),
        progress: typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? raw.progress : 0,
        message: typeof raw.message === 'string' && raw.message.length > 0 ? raw.message : 'Initializing...',
        outputPath: typeof raw.outputPath === 'string' ? raw.outputPath : undefined,
        error: typeof raw.error === 'string' ? raw.error : undefined,
        errorDetails: typeof raw.errorDetails === 'string' ? raw.errorDetails : undefined,
        audioStatus:
            raw.audioStatus === 'pending' || raw.audioStatus === 'available' || raw.audioStatus === 'unavailable' || raw.audioStatus === 'failed'
                ? raw.audioStatus
                : undefined,
        videoMetadata: normalizeVideoMetadata(raw.videoMetadata),
        startTime,
        updatedAt,
        endTime: typeof raw.endTime === 'number' && Number.isFinite(raw.endTime) ? raw.endTime : undefined,
        cancelRequested: raw.cancelRequested === true,
        retryCount:
            typeof raw.retryCount === 'number' && Number.isFinite(raw.retryCount) && raw.retryCount >= 0
                ? Math.floor(raw.retryCount)
                : 0,
        checkpoint: normalizeCheckpoint(raw.checkpoint),
        progressEvents: normalizeProgressEvents(raw.progressEvents, raw.id),
        request: normalizeRequest(raw.request),
    };
}

export class JobStore {
    private jobs: Map<string, JobStatus> = new Map();
    private readonly jobsFile: string;
    private readonly syncVideoLibrary: boolean;

    constructor(jobsFile = JOBS_FILE) {
        this.jobsFile = jobsFile;
        this.syncVideoLibrary = jobsFile === JOBS_FILE;
        this.load();
        this.recoverInterruptedJobs();
        if (this.syncVideoLibrary) videoLibraryStore.syncJobs(this.jobs.values());
    }

    private load() {
        if (!fs.existsSync(this.jobsFile)) {
            return;
        }

        try {
            const data = JSON.parse(fs.readFileSync(this.jobsFile, 'utf8'));
            if (!Array.isArray(data)) {
                return;
            }

            for (const item of data) {
                const job = normalizeJobRecord(item);
                if (job) {
                    this.jobs.set(job.id, job);
                }
            }
        } catch {
            // Ignore invalid persisted state and keep the process running.
        }
    }

    private save() {
        try {
            const data = Array.from(this.jobs.values());
            fs.mkdirSync(path.dirname(this.jobsFile), { recursive: true });
            const tempPath = `${this.jobsFile}.tmp`;
            fs.writeFileSync(tempPath, JSON.stringify(data, null, 2));
            fs.renameSync(tempPath, this.jobsFile);
        } catch {
            // Ignore persistence failures to avoid crashing adapters.
        }
    }

    private recoverInterruptedJobs() {
        const now = Date.now();
        let changed = false;

        for (const [id, job] of this.jobs.entries()) {
            if (job.status !== 'pending' && job.status !== 'processing' && job.status !== 'cancelling') {
                continue;
            }

            const phase = job.phase === 'completed' ? 'render' : job.phase;
            const interruptedAt = job.updatedAt || job.startTime;
            const message =
                phase === 'render' && hasSceneData(job)
                    ? 'Application restarted before rendering finished. Recovery queued.'
                    : 'Application restarted before generation finished. Recovery queued.';

            this.jobs.set(id, {
                ...job,
                status: 'pending',
                phase,
                message,
                error: undefined,
                errorDetails: `Job was last updated at ${new Date(interruptedAt).toISOString()} before the process exited.`,
                cancelRequested: false,
                endTime: undefined,
                updatedAt: now,
            });
            changed = true;
        }

        if (changed) {
            this.save();
        }
    }

    public set(id: string, status: Partial<JobStatus>) {
        const existing = this.jobs.get(id) || {
            id,
            status: 'pending' as const,
            phase: 'generate' as const,
            stage: 'queued' as const,
            progress: 0,
            message: 'Initializing...',
            startTime: Date.now(),
            updatedAt: Date.now(),
            cancelRequested: false,
            retryCount: 0,
        };

        const updated = {
            ...existing,
            ...status,
            updatedAt: typeof status.updatedAt === 'number' ? status.updatedAt : Date.now(),
        } as JobStatus;

        const snapshot: JobProgressSnapshot = {
            jobId: id,
            status: updated.status,
            phase: updated.phase,
            stage: updated.stage,
            progress: Math.max(0, Math.min(100, Number(updated.progress) || 0)),
            message: updated.message.slice(0, 500),
            timestamp: new Date(updated.updatedAt).toISOString(),
        };
        const previousEvents = existing.progressEvents ?? [];
        const previous = previousEvents[previousEvents.length - 1];
        const changed = !previous || previous.status !== snapshot.status || previous.phase !== snapshot.phase || previous.stage !== snapshot.stage || previous.progress !== snapshot.progress || previous.message !== snapshot.message;
        updated.progressEvents = (changed ? [...previousEvents, snapshot] : previousEvents).slice(-MAX_PROGRESS_EVENTS);

        if (status.phase && status.phase !== existing.phase && !status.checkpoint) {
            updated.checkpoint = {
                phase: status.phase,
                stage: status.stage || updated.stage,
                savedAt: updated.updatedAt,
                artifactPaths: existing.checkpoint?.artifactPaths,
                artifactFingerprint: existing.checkpoint?.artifactFingerprint,
            };
        }

        this.jobs.set(id, updated);
        this.save();
        if (this.syncVideoLibrary) videoLibraryStore.upsertJob(updated);
        jobProgressBus.publish(updated);
        return updated;
    }

    public get(id: string): JobStatus | undefined {
        return this.jobs.get(id);
    }

    public saveCheckpoint(id: string, checkpoint: JobCheckpoint): JobStatus {
        return this.set(id, { checkpoint, phase: checkpoint.phase });
    }

    public transition(id: string, event: JobEvent, patch: Partial<JobStatus> = {}): JobStatus {
        const current = this.jobs.get(id);
        if (!current) throw new Error(`Job not found: ${id}`);
        return this.set(id, { ...patch, status: nextJobState(current.status, event) });
    }

    public all(): JobStatus[] {
        return Array.from(this.jobs.values());
    }
}

export const jobStore = new JobStore();
