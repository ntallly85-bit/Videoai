import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { deleteJobScene, reorderJobScenes, updateSceneInJob } from '../infrastructure/pipeline/scene-editor';
import { resolveJobStorage } from '../infrastructure/persistence/job-storage-resolver';
import { jobStore } from '../infrastructure/persistence/job-store';
import type { JobStatus } from '../shared/contracts/job.contract';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { decodeUploadedImage, storeSceneAsset } from '../lib/scene-asset';
import { refineSceneAI } from '../services/ai.service';
import { resolveProjectPath } from '../shared/runtime/paths';
import { renderJobVideo, resolveRendererKind } from '../renderers';
import { parseScript } from '../lib/script-parser';
import { writeSceneDataFile } from '../lib/scene-data-storage';

type SceneDataFile = { scenes: any[]; [key: string]: unknown };
export type SceneDataState = 'not_started' | 'creating' | 'saved' | 'failed' | 'missing';
export type SceneDataResult = {
    state: SceneDataState;
    scenes: any[];
    partial?: boolean;
    updatedAt?: string;
    message?: string;
    recovered?: boolean;
};

type SceneServiceDeps = {
    getJob: (jobId: string) => JobStatus | undefined;
    resolveStorage: typeof resolveJobStorage;
    /** Where attached stills are stored; defaults to input/visuals/. */
    assetsDir?: () => string;
};

const defaultDeps: SceneServiceDeps = {
    getJob: jobStore.get.bind(jobStore),
    resolveStorage: resolveJobStorage,
}

function readSceneData(dataPath: string): SceneDataFile {
    if (!fs.existsSync(dataPath)) {
        throw new NotFoundError('Scene data not found.');
    }

    const data = JSON.parse(fs.readFileSync(dataPath, 'utf8')) as SceneDataFile;
    if (!data || !Array.isArray(data.scenes)) throw new Error('Scene data file has an invalid shape.');
    return data;
}

function getSceneOrThrow(scenes: any[], sceneIndex: number) {
    const scene = scenes[sceneIndex];
    if (!scene) {
        throw new NotFoundError('Scene not found.');
    }

    return scene;
}

function findRenderedMp4(root: string): string | undefined {
    const pending = [root];
    while (pending.length) {
        const current = pending.pop()!;
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const fullPath = path.join(current, entry.name);
            if (entry.isDirectory()) pending.push(fullPath);
            else if (entry.isFile() && entry.name.endsWith('.mp4')) return fullPath;
        }
    }
    return undefined;
}

function fingerprint(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value ?? '')).digest('hex').slice(0, 16);
}

function resolveFfprobe(): string {
    const envBin = process.env.FFPROBE_BIN;
    if (envBin && fs.existsSync(envBin)) return envBin;
    if (process.env.PREFIX) {
        const termuxBin = path.join(process.env.PREFIX, 'bin', 'ffprobe');
        if (fs.existsSync(termuxBin)) return termuxBin;
    }
    const bundled = require('ffprobe-static') as { path?: string } | string;
    const bundledPath = typeof bundled === 'string' ? bundled : bundled.path;
    if (bundledPath && fs.existsSync(bundledPath)) return bundledPath;
    return 'ffprobe';
}

type ProbedVideo = { durationSec: number; width: number; height: number; hasAudio: boolean };

function probeVideo(file: string): ProbedVideo {
    const raw = execFileSync(resolveFfprobe(), [
        '-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file,
    ], { encoding: 'utf8', timeout: 15000 });
    const parsed = JSON.parse(raw) as { streams?: { codec_type?: string; width?: number; height?: number }[]; format?: { duration?: string } };
    const streams = parsed.streams || [];
    const video = streams.find((stream) => stream.codec_type === 'video');
    const durationSec = Number(parsed.format?.duration || 0);
    if (!video || !Number.isFinite(durationSec) || durationSec <= 0 || !video.width || !video.height) {
        throw new Error('ffprobe could not validate the rendered scene video.');
    }
    return {
        durationSec,
        width: video.width,
        height: video.height,
        hasAudio: streams.some((stream) => stream.codec_type === 'audio'),
    };
}

function findReusableArtifact(scenesDir: string, expected: Record<string, string>) {
    if (!fs.existsSync(scenesDir)) return undefined;
    for (const entry of fs.readdirSync(scenesDir)) {
        if (!entry.endsWith('.mp4.json')) continue;
        try {
            const manifest = JSON.parse(fs.readFileSync(path.join(scenesDir, entry), 'utf8')) as Record<string, unknown>;
            const matches = Object.entries(expected).every(([key, value]) => manifest[key] === value);
            const outputPath = typeof manifest.outputPath === 'string' ? manifest.outputPath : '';
            if (!matches || !outputPath || !fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) continue;
            const probe = probeVideo(outputPath);
            return { ...manifest, ...probe, reused: true };
        } catch {
            // A stale or invalid manifest is ignored and replaced by a new render.
        }
    }
    return undefined;
}

export function sceneArtifactKey(scene: Record<string, unknown>, sceneIndex: number, rendererKind: string): Record<string, string> {
    return {
        sceneId: `scene-${sceneIndex + 1}`,
        assetFingerprint: fingerprint(scene.visual ?? scene.localAsset),
        voiceFingerprint: fingerprint(scene.audioPath ?? scene.voiceConfig),
        scriptFingerprint: fingerprint(scene.voiceoverText),
        rendererKind,
    };
}

export class SceneAppService {
    constructor(private readonly deps: SceneServiceDeps = defaultDeps) {}

    getJobQuality(jobId: string) {
        const storage = this.deps.resolveStorage(jobId);
        const candidates = [
            path.join(storage.outputDir, 'final.mp4'),
            path.join(storage.workspaceDir, 'render', 'final.mp4'),
        ];
        const outputPath = candidates.find((candidate) => fs.existsSync(candidate)) || findRenderedMp4(storage.outputDir);
        if (!outputPath) {
            return { valid: false, reason: 'No rendered MP4 was found.', outputPath: null };
        }

        try {
            const probe = probeVideo(outputPath);
            return { valid: true, reason: null, outputPath, ...probe };
        } catch (error) {
            return {
                valid: false,
                reason: error instanceof Error ? error.message : 'MP4 validation failed.',
                outputPath,
            };
        }
    }

    getJobScenes(jobId: string): SceneDataResult {
        const job = this.deps.getJob(jobId);
        if (!job) throw new NotFoundError('Job not found.');
        const storage = this.deps.resolveStorage(jobId);
        const candidates = storage.sceneDataCandidates?.length ? storage.sceneDataCandidates : [storage.sceneDataPath];
        for (const candidate of candidates) {
            if (!fs.existsSync(candidate)) continue;
            try {
                const data = readSceneData(candidate);
                return {
                    state: 'saved',
                    scenes: data.scenes,
                    partial: data.partial === true,
                    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
                };
            } catch {
                // A corrupt alternate is not treated as valid source data.
            }
        }

        if (job.status === 'failed' || job.status === 'cancelled') {
            return { state: 'failed', scenes: [], message: job.error || job.message || 'Scene creation did not complete.' };
        }
        if (job.status === 'completed' || job.status === 'awaiting_review' || job.phase === 'render' || job.phase === 'completed') {
            return { state: 'missing', scenes: [], message: 'The job exists, but its saved scene data is missing.' };
        }
        if ((job.status === 'pending' || job.status === 'processing') && ['queued', 'planning'].includes(job.stage || 'queued')) {
            return { state: 'not_started', scenes: [], message: 'Scene creation has not started yet.' };
        }
        return { state: 'creating', scenes: [], message: 'Scene data is being prepared.' };
    }

    async recoverJobScenes(jobId: string): Promise<SceneDataResult> {
        const job = this.deps.getJob(jobId);
        if (!job) throw new NotFoundError('Job not found.');
        const current = this.getJobScenes(jobId);
        if (current.state === 'saved') return current;
        if (current.state !== 'missing' && current.state !== 'failed') {
            throw new ConflictError('Scene recovery is only available after generation has stopped and scene data is missing.');
        }
        const request = job.request;
        const script = request?.script;
        if (!script?.trim()) {
            return { state: 'missing', scenes: [], message: 'No stored source script is available to rebuild scene data.' };
        }

        // parseScript is a deterministic local parser; this recovery path does
        // not call AI providers, download media, or create a replacement job.
        const parsed = await parseScript(script);
        if (parsed.scenes.length === 0) {
            return { state: 'missing', scenes: [], message: 'The stored source script did not contain recoverable scenes.' };
        }
        const storage = this.deps.resolveStorage(jobId);
        const restored = {
            jobId,
            title: job.title || request?.title,
            scenes: parsed.scenes.map((scene) => ({ ...scene, visual: null })),
            totalDuration: parsed.totalDuration,
            style: parsed.videoStyle,
            recoveredFrom: 'stored-script',
            recoveredAt: new Date().toISOString(),
        };
        writeSceneDataFile(storage.outputDir, restored);
        return {
            state: 'saved',
            scenes: restored.scenes,
            updatedAt: restored.recoveredAt,
            message: 'Scene structure was rebuilt from the stored script. Original media references may be unavailable.',
            recovered: true,
        };
    }

    updateScene(jobId: string, sceneIndex: number, updates: unknown) {
        const outputDir = this.deps.resolveStorage(jobId).outputDir;
        return updateSceneInJob(outputDir, sceneIndex, updates);
    }

    /**
     * Attach a user-supplied image to one scene. The file lands in
     * input/visuals/ and the scene records it as `localAsset`, so this scene is
     * produced from the attachment while every other scene keeps generating.
     * A previously generated visual for this scene is cleared so the new
     * attachment is actually used on the next run.
     */
    attachSceneAsset(jobId: string, sceneIndex: number, payload: { dataBase64: string; filename?: string }) {
        const storage = this.deps.resolveStorage(jobId);
        const data = readSceneData(storage.sceneDataPath);
        getSceneOrThrow(data.scenes, sceneIndex);

        const bytes = decodeUploadedImage(String(payload?.dataBase64 ?? ''));
        const stored = storeSceneAsset(sceneIndex, bytes, this.deps.assetsDir?.());

        const scene = data.scenes[sceneIndex];
        scene.localAsset = stored.name;
        scene.visual = undefined;
        scene.visualStatus = 'pending';
        scene.visualError = undefined;
        scene.visualOrigin = 'local';
        data.updatedAt = new Date().toISOString();
        writeSceneDataFile(storage.outputDir, data);

        return { scene, localAsset: stored.name, url: stored.url, bytes: stored.bytes };
    }

    /** Detach the scene's uploaded image so the scene generates again. */
    clearSceneAsset(jobId: string, sceneIndex: number) {
        const storage = this.deps.resolveStorage(jobId);
        const data = readSceneData(storage.sceneDataPath);
        getSceneOrThrow(data.scenes, sceneIndex);

        const scene = data.scenes[sceneIndex];
        if (!scene.localAsset) throw new BadRequestError('This scene has no attached image.');
        scene.localAsset = undefined;
        scene.visual = undefined;
        scene.visualStatus = 'pending';
        scene.visualError = undefined;
        scene.visualOrigin = undefined;
        data.updatedAt = new Date().toISOString();
        writeSceneDataFile(storage.outputDir, data);

        return { scene };
    }

    reorderScenes(jobId: string, fromIndex: number, toIndex: number) {
        const outputDir = this.deps.resolveStorage(jobId).outputDir;
        return reorderJobScenes(outputDir, fromIndex, toIndex);
    }

    deleteScene(jobId: string, sceneIndex: number) {
        const outputDir = this.deps.resolveStorage(jobId).outputDir;
        return deleteJobScene(outputDir, sceneIndex);
    }

    async refineScene(jobId: string, sceneIndex: number, instruction: string) {
        const storage = this.deps.resolveStorage(jobId);
        const outputDir = storage.outputDir;
        const data = readSceneData(storage.sceneDataPath);
        const scene = getSceneOrThrow(data.scenes, sceneIndex);
        const refined = await refineSceneAI(scene.voiceoverText, scene.searchKeywords, instruction);
        return updateSceneInJob(outputDir, sceneIndex, refined);
    }

    async renderScene(jobId: string, sceneIndex: number) {
        const storage = this.deps.resolveStorage(jobId);
        const data = readSceneData(storage.sceneDataPath);
        const scene = getSceneOrThrow(data.scenes, sceneIndex);
        const rendererKind = resolveRendererKind();
        const scenesDir = path.join(storage.workspaceDir, 'render', 'scenes');
        const expected = sceneArtifactKey(scene, sceneIndex, rendererKind);
        const reusable = findReusableArtifact(scenesDir, expected);
        if (reusable) return reusable;

        const version = String(Date.now());
        const tempParent = resolveProjectPath('workspace', 'tmp');
        fs.mkdirSync(tempParent, { recursive: true });
        const tempRoot = fs.mkdtempSync(path.join(tempParent, `scene-render-${storage.publicId}-`));
        const outputPath = path.join(scenesDir, `scene_${sceneIndex + 1}_v${version}.mp4`);

        try {
            fs.writeFileSync(path.join(tempRoot, 'scene-data.json'), JSON.stringify({
                ...data,
                scenes: [scene],
                totalDuration: Number(scene.duration) || 4,
            }, null, 2));
            const rendered = await renderJobVideo({
                outputDir: tempRoot,
                exportCaptions: scene.showText !== false,
            });
            const source = rendered && fs.existsSync(rendered) ? rendered : findRenderedMp4(tempRoot);
            if (!source || !fs.existsSync(source) || fs.statSync(source).size === 0) {
                throw new Error('Scene renderer produced no readable MP4 artifact.');
            }

            fs.mkdirSync(scenesDir, { recursive: true });
            fs.copyFileSync(source, outputPath);
            const probe = probeVideo(outputPath);
            const expectedDurationSec = Number(scene.duration) || 4;
            if (Math.abs(probe.durationSec - expectedDurationSec) > Math.max(0.5, expectedDurationSec * 0.25)) {
                throw new Error(`Rendered scene duration mismatch: expected ${expectedDurationSec}s, got ${probe.durationSec.toFixed(3)}s.`);
            }
            const manifest = {
                ...expected,
                sceneVersion: version,
                outputPath,
                expectedDurationSec,
                ...probe,
                reused: false,
                validatedAt: new Date().toISOString(),
            };
            fs.writeFileSync(`${outputPath}.json`, JSON.stringify(manifest, null, 2));
            return manifest;
        } catch (error) {
            try {
                if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
                if (fs.existsSync(`${outputPath}.json`)) fs.unlinkSync(`${outputPath}.json`);
            } catch {
                // Preserve the original rendering or validation error.
            }
            throw error;
        } finally {
            fs.rmSync(tempRoot, { recursive: true, force: true });
        }
    }
}

export const sceneAppService = new SceneAppService();
