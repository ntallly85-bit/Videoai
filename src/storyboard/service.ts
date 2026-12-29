import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { continueJobToRender, registerJobForRender } from '../services/job.service';
import { jobStore } from '../infrastructure/persistence/job-store';
import { resolveProjectPath } from '../shared/runtime/paths';
import { logInfo } from '../shared/logging/runtime-logging';
import { compileStoryboard, estimateStoryboard, type CompiledSceneData, type EstimateSummary } from './compiler';
import { ingestAudio, ingestImage, requireAsset, deleteAsset } from './media';
import {
    deleteProjectDir,
    ensureProjectDirs,
    listProjectSummaries,
    newItemId,
    newProjectId,
    projectPaths,
    readAssetIndex,
    readProject,
    writeJsonFile,
    writeProject,
} from './paths';
import { renderStoryboardVideo } from './render';
import {
    storyboardProjectSchema,
    storyboardProjectUpdateSchema,
    storyboardSettingsSchema,
    type StoryboardAsset,
    type StoryboardItem,
    type StoryboardProject,
    type StoryboardProjectUpdate,
    type StoryboardSettings,
} from './types';

export interface ProjectBundle {
    project: StoryboardProject;
    assets: StoryboardAsset[];
    estimate: EstimateSummary | null;
    estimateError?: string;
}

function defaultSettings(): StoryboardSettings {
    return storyboardSettingsSchema.parse({});
}

export function createProject(input: { title?: string; settings?: Partial<StoryboardSettings> } = {}): StoryboardProject {
    const settings = storyboardSettingsSchema.parse({ ...defaultSettings(), ...(input.settings ?? {}) });
    const now = new Date().toISOString();
    const project: StoryboardProject = {
        version: 1,
        id: newProjectId(),
        title: (input.title ?? 'فيديو من صوري').slice(0, 120),
        createdAt: now,
        updatedAt: now,
        settings,
        items: [],
    };
    writeProject(project);
    logInfo(`[STORYBOARD] created project ${project.id}`);
    return project;
}

export function getProject(projectId: string): StoryboardProject {
    return readProject(projectId);
}

export function listProjects() {
    return listProjectSummaries();
}

export function getBundle(projectId: string): ProjectBundle {
    const project = readProject(projectId);
    const assets = readAssetIndex(projectId).assets;
    if (project.items.length === 0) {
        return { project, assets, estimate: null };
    }
    try {
        return { project, assets, estimate: estimateStoryboard(project, assets) };
    } catch (error) {
        return { project, assets, estimate: null, estimateError: (error as Error).message };
    }
}

export function updateProject(projectId: string, update: StoryboardProjectUpdate): StoryboardProject {
    const current = readProject(projectId);
    const parsed = storyboardProjectUpdateSchema.parse(update);
    const next: StoryboardProject = {
        ...current,
        title: parsed.title ?? current.title,
        settings: parsed.settings ?? current.settings,
        items: parsed.items ?? current.items,
        updatedAt: new Date().toISOString(),
    };

    const known = new Set(readAssetIndex(projectId).assets.map((asset) => asset.id));
    const seenItems = new Set<string>();
    for (const item of next.items) {
        if (seenItems.has(item.id)) throw new BadRequestError('عنصر مكرر في لوحة القصة.');
        seenItems.add(item.id);
        if (!known.has(item.assetId)) throw new BadRequestError('عنصر يشير إلى صورة غير موجودة.');
        if (item.audio?.mode === 'file' && item.audio.fileAssetId && !known.has(item.audio.fileAssetId)) {
            throw new BadRequestError('عنصر يشير إلى ملف صوتي غير موجود.');
        }
    }

    const validated = storyboardProjectSchema.parse({ ...next, version: 1 });
    writeProject(validated);
    return validated;
}

export function deleteProject(projectId: string): void {
    const active = jobStore
        .all()
        .find(
            (job) =>
                job.request?.options?.mode === 'storyboard' &&
                job.request?.options?.projectId === projectId &&
                !['completed', 'failed', 'cancelled'].includes(job.status),
        );
    if (active) {
        throw new ConflictError('لا يمكن حذف المشروع أثناء إنشاء فيديو منه. انتظر انتهاء المهمة أو ألغِها.');
    }
    deleteProjectDir(projectId);
    logInfo(`[STORYBOARD] deleted project ${projectId}`);
}

export async function addImage(
    projectId: string,
    buffer: Buffer,
    originalName: string,
): Promise<{ asset: StoryboardAsset; item: StoryboardItem | null; project: StoryboardProject }> {
    const project = readProject(projectId);
    if (project.items.length >= 60) {
        throw new BadRequestError('الحد الأقصى 60 صورة لكل مشروع.');
    }
    const { asset, reused } = await ingestImage(projectId, buffer, originalName);
    if (reused) {
        return { asset, item: null, project };
    }
    const item: StoryboardItem = {
        id: newItemId(),
        assetId: asset.id,
        durationSec: project.settings.defaultDurationSec,
        motion: 'auto',
        grade: 'none',
        audio: { mode: 'none' },
    };
    const updated = updateProject(projectId, { items: [...project.items, item] });
    return { asset, item, project: updated };
}

export async function addAudio(projectId: string, buffer: Buffer, originalName: string): Promise<StoryboardAsset> {
    readProject(projectId);
    const { asset } = await ingestAudio(projectId, buffer, originalName);
    return asset;
}

export function removeAsset(projectId: string, assetId: string): void {
    const project = readProject(projectId);
    const referenced = project.items.some(
        (item) => item.assetId === assetId || item.audio?.fileAssetId === assetId,
    );
    deleteAsset(projectId, assetId, referenced);
}

export function removeItem(projectId: string, itemId: string): StoryboardProject {
    const project = readProject(projectId);
    return updateProject(projectId, { items: project.items.filter((item) => item.id !== itemId) });
}

export interface RenderAccepted {
    jobId: string;
    publicId: string;
    statusPageUrl: string;
    totalDurationSec: number;
}

/**
 * Compile the storyboard into the shared scene-data contract and hand the
 * render to the existing job queue. The AI pipeline is never involved: this
 * path only ever runs the render phase.
 */
export async function renderProject(projectId: string): Promise<RenderAccepted> {
    const project = readProject(projectId);
    const assets = readAssetIndex(projectId).assets;
    const compiled = compileStoryboard(project, assets);

    const suffix = randomBytes(3).toString('hex');
    const publicId = `${project.id}-${suffix}`;
    const jobId = `job_${Date.now()}_sb${randomBytes(2).toString('hex')}`;
    const outputDir = resolveProjectPath('output', publicId);
    fs.mkdirSync(outputDir, { recursive: true });

    const sceneDataFile = path.join(outputDir, 'scene-data.json');
    writeJsonFile(sceneDataFile, compiled);

    registerJobForRender(jobId, publicId, project.title, `storyboard:${project.id}`, {
        orientation: compiled.orientation === 'landscape' ? 'landscape' : 'portrait',
        language: 'ar',
        showText: compiled.storyboard.captionsEnabled,
        backgroundMusic: '',
        skipReview: true,
        projectId: project.id,
        mode: 'storyboard',
    });
    await continueJobToRender(jobId);

    logInfo(`[STORYBOARD] queued render ${jobId} for project ${project.id} (${compiled.scenes.length} scenes)`);
    return {
        jobId,
        publicId,
        statusPageUrl: `/jobs/${jobId}`,
        totalDurationSec: compiled.totalDuration,
    };
}

const projectLocks = new Map<string, Promise<unknown>>();

async function withProjectLock<T>(projectId: string, task: () => Promise<T>): Promise<T> {
    const previous = projectLocks.get(projectId) ?? Promise.resolve();
    const next = previous.then(task, task);
    projectLocks.set(projectId, next.catch(() => undefined));
    try {
        return await next;
    } finally {
        if (projectLocks.get(projectId) === next) projectLocks.delete(projectId);
    }
}

function previewSignature(compiled: CompiledSceneData): string {
    return createHash('sha1')
        .update(
            JSON.stringify({
                title: compiled.title,
                scenes: compiled.scenes,
                block: compiled.storyboard,
            }),
        )
        .digest('hex');
}

export interface PreviewResult {
    file: string;
    cached: boolean;
    durationSec: number;
}

/** Fast, low-resolution preview (half size, ultrafast) rendered outside the queue. */
export async function renderPreview(projectId: string): Promise<PreviewResult> {
    const project = readProject(projectId);
    const assets = readAssetIndex(projectId).assets;
    const compiled = compileStoryboard(project, assets);
    const paths = projectPaths(projectId);
    ensureProjectDirs(paths);

    const signature = previewSignature(compiled);
    const signatureFile = path.join(paths.previewDir, 'signature.json');
    const previewFile = path.join(paths.previewDir, 'preview.mp4');
    if (fs.existsSync(previewFile) && fs.existsSync(signatureFile)) {
        try {
            const stored = JSON.parse(fs.readFileSync(signatureFile, 'utf8')) as { signature?: string; durationSec?: number };
            if (stored.signature === signature) {
                return { file: previewFile, cached: true, durationSec: stored.durationSec ?? compiled.totalDuration };
            }
        } catch {
            /* stale or corrupt marker: rebuild the preview */
        }
    }

    return withProjectLock(projectId, async () => {
        const width = Math.max(360, Math.round(compiled.storyboard.width / 2 / 2) * 2);
        const height = Math.max(360, Math.round(compiled.storyboard.height / 2 / 2) * 2);
        const previewSceneData: CompiledSceneData = {
            ...compiled,
            storyboard: {
                ...compiled.storyboard,
                width,
                height,
                quality: 'fast',
                captionFontSize: Math.round(compiled.storyboard.captionFontSize / 2),
            },
        };
        writeJsonFile(path.join(paths.previewDir, 'scene-data.json'), previewSceneData);
        const result = await renderStoryboardVideo({
            outputDir: paths.previewDir,
            options: { mode: 'storyboard', orientation: 'portrait', language: 'ar', showText: true, backgroundMusic: '' },
            shouldCancel: () => false,
        });
        const produced = path.join(paths.previewDir, path.basename(result.outputPath));
        fs.renameSync(produced, previewFile);
        fs.writeFileSync(signatureFile, JSON.stringify({ signature, durationSec: result.durationSec }), 'utf8');
        return { file: previewFile, cached: false, durationSec: result.durationSec };
    });
}

export function previewFilePath(projectId: string): string {
    const file = path.join(projectPaths(projectId).previewDir, 'preview.mp4');
    if (!fs.existsSync(file)) throw new NotFoundError('لا توجد معاينة جاهزة بعد.');
    return file;
}

export function requireImageAsset(projectId: string, assetId: string): StoryboardAsset {
    return requireAsset(projectId, assetId);
}
