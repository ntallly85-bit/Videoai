import * as fs from 'node:fs';
import * as path from 'node:path';
import { JobStatus } from '../../shared/contracts/job.contract';
import { resolveProjectPath, resolveWorkspacePath } from '../../shared/runtime/paths';

const LIBRARY_FILE = resolveWorkspacePath('cache', 'video-library.json');

export interface VideoLibraryEntry {
    id: string;
    jobId: string;
    title: string;
    description: string;
    createdAt: string;
    status: JobStatus['status'];
    phase: JobStatus['phase'];
    stage?: JobStatus['stage'];
    progress: number;
    orientation: 'portrait' | 'landscape';
    durationSeconds: number | null;
    resolution: string | null;
    videoPath: string | null;
    thumbnailPath: string | null;
    fileAvailable: boolean;
    script: string;
    sceneCount: number;
    audioStatus: JobStatus['audioStatus'] | null;
    error: string | null;
    updatedAt: string;
}

function safeSceneCount(sceneDataPath: string): number {
    try {
        const parsed = JSON.parse(fs.readFileSync(sceneDataPath, 'utf8')) as { scenes?: unknown[] };
        return Array.isArray(parsed.scenes) ? parsed.scenes.length : 0;
    } catch {
        return 0;
    }
}

function normalizeEntry(value: unknown): VideoLibraryEntry | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    if (typeof raw.jobId !== 'string' || typeof raw.id !== 'string') return null;
    const statuses: JobStatus['status'][] = ['pending', 'processing', 'awaiting_review', 'cancelling', 'cancelled', 'completed', 'failed'];
    const phases: JobStatus['phase'][] = ['generate', 'review', 'render', 'completed'];
    return {
        id: raw.id,
        jobId: raw.jobId,
        title: typeof raw.title === 'string' ? raw.title : 'Untitled video',
        description: typeof raw.description === 'string' ? raw.description : '',
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
        status: statuses.includes(raw.status as JobStatus['status']) ? raw.status as JobStatus['status'] : 'failed',
        phase: phases.includes(raw.phase as JobStatus['phase']) ? raw.phase as JobStatus['phase'] : 'generate',
        stage: typeof raw.stage === 'string' ? raw.stage as JobStatus['stage'] : undefined,
        progress: typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? Math.max(0, Math.min(100, raw.progress)) : 0,
        orientation: raw.orientation === 'landscape' ? 'landscape' : 'portrait',
        durationSeconds: typeof raw.durationSeconds === 'number' && Number.isFinite(raw.durationSeconds) ? raw.durationSeconds : null,
        resolution: typeof raw.resolution === 'string' ? raw.resolution : null,
        videoPath: typeof raw.videoPath === 'string' ? raw.videoPath : null,
        thumbnailPath: typeof raw.thumbnailPath === 'string' ? raw.thumbnailPath : null,
        fileAvailable: raw.fileAvailable === true,
        script: typeof raw.script === 'string' ? raw.script : '',
        sceneCount: typeof raw.sceneCount === 'number' && Number.isFinite(raw.sceneCount) ? Math.max(0, Math.floor(raw.sceneCount)) : 0,
        audioStatus: raw.audioStatus === 'pending' || raw.audioStatus === 'available' || raw.audioStatus === 'unavailable' || raw.audioStatus === 'failed' ? raw.audioStatus : null,
        error: typeof raw.error === 'string' ? raw.error : null,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    };
}

export class VideoLibraryStore {
    private readonly entries = new Map<string, VideoLibraryEntry>();
    private readonly file: string;

    constructor(file = LIBRARY_FILE) {
        this.file = file;
        this.load();
    }

    private load(): void {
        if (!fs.existsSync(this.file)) return;
        try {
            const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            if (!Array.isArray(raw)) return;
            raw.forEach((item) => {
                const entry = normalizeEntry(item);
                if (entry) this.entries.set(entry.jobId, entry);
            });
        } catch {
            // Preserve app availability; the original file is left untouched for recovery.
        }
    }

    private save(): void {
        const tempFile = `${this.file}.tmp`;
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true });
            fs.writeFileSync(tempFile, JSON.stringify(Array.from(this.entries.values()), null, 2));
            fs.renameSync(tempFile, this.file);
        } catch {
            try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch { /* best-effort temp cleanup only */ }
        }
    }

    upsertJob(job: JobStatus): VideoLibraryEntry {
        const request = job.request;
        const publicId = job.publicId;
        const outputDir = publicId
            ? resolveProjectPath('output', publicId)
            : job.outputPath ? path.dirname(job.outputPath) : null;
        const sceneDataPath = outputDir ? path.join(outputDir, 'scene-data.json') : null;
        const thumbnail = outputDir ? path.join(outputDir, 'thumbnail.jpg') : null;
        let sceneCount = sceneDataPath && fs.existsSync(sceneDataPath) ? safeSceneCount(sceneDataPath) : 0;
        const metadata = job.videoMetadata;
        let orientation: 'portrait' | 'landscape' = request?.options.orientation === 'landscape' ? 'landscape' : 'portrait';
        if (sceneDataPath && fs.existsSync(sceneDataPath)) {
            try {
                const sceneData = JSON.parse(fs.readFileSync(sceneDataPath, 'utf8')) as { orientation?: string; scenes?: unknown[] };
                if (sceneData.orientation === 'landscape') orientation = 'landscape';
                if (sceneData.orientation === 'portrait') orientation = 'portrait';
                if (Array.isArray(sceneData.scenes)) sceneCount = sceneData.scenes.length;
            } catch { /* keep the request-derived values */ }
        }
        const videoPath = job.outputPath || null;
        const previous = this.entries.get(job.id);
        const entry: VideoLibraryEntry = {
            id: publicId || previous?.id || `job_${job.id}`,
            jobId: job.id,
            title: request?.title || job.title || previous?.title || 'Untitled video',
            description: (request?.script || previous?.description || '').slice(0, 500),
            createdAt: previous?.createdAt || new Date(job.startTime).toISOString(),
            status: job.status,
            phase: job.phase,
            stage: job.stage,
            progress: job.progress,
            orientation,
            durationSeconds: metadata?.durationSeconds ?? previous?.durationSeconds ?? null,
            resolution: metadata ? `${metadata.width}x${metadata.height}` : previous?.resolution || null,
            videoPath,
            thumbnailPath: thumbnail && fs.existsSync(thumbnail) ? thumbnail : previous?.thumbnailPath || null,
            fileAvailable: Boolean(videoPath && fs.existsSync(videoPath)),
            script: request?.script || previous?.script || '',
            sceneCount: sceneCount || previous?.sceneCount || 0,
            audioStatus: job.audioStatus || previous?.audioStatus || null,
            error: job.error || null,
            updatedAt: new Date(job.updatedAt || Date.now()).toISOString(),
        };
        this.entries.set(job.id, entry);
        this.save();
        return entry;
    }

    syncJobs(jobs: Iterable<JobStatus>): void {
        for (const job of jobs) this.upsertJob(job);
    }

    all(): VideoLibraryEntry[] {
        return Array.from(this.entries.values())
            .map((entry) => ({
                ...entry,
                fileAvailable: Boolean(entry.videoPath && fs.existsSync(entry.videoPath)),
                thumbnailPath: entry.thumbnailPath && fs.existsSync(entry.thumbnailPath) ? entry.thumbnailPath : null,
            }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    get(jobId: string): VideoLibraryEntry | undefined {
        return this.entries.get(jobId);
    }
}

export const videoLibraryStore = new VideoLibraryStore();
