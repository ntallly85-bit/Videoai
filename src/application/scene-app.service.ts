import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { deleteJobScene, reorderJobScenes, updateSceneInJob } from '../infrastructure/pipeline/scene-editor';
import { resolveJobStorage } from '../infrastructure/persistence/job-storage-resolver';
import { NotFoundError } from '../lib/errors';
import { refineSceneAI } from '../services/ai.service';
import { resolveProjectPath } from '../shared/runtime/paths';
import { renderJobVideo, resolveRendererKind } from '../renderers';

type SceneDataFile = { scenes: any[]; [key: string]: unknown };

function getJobOutputDir(jobId: string): string {
    return resolveJobStorage(jobId).outputDir;
}

function readSceneData(outputDir: string): SceneDataFile {
    const dataPath = path.join(outputDir, 'scene-data.json');
    if (!fs.existsSync(dataPath)) {
        throw new NotFoundError('Scene data not found.');
    }

    return JSON.parse(fs.readFileSync(dataPath, 'utf8')) as SceneDataFile;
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
    getJobQuality(jobId: string) {
        const storage = resolveJobStorage(jobId);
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

    getJobScenes(jobId: string) {
        const outputDir = getJobOutputDir(jobId);
        return readSceneData(outputDir).scenes;
    }

    updateScene(jobId: string, sceneIndex: number, updates: unknown) {
        const outputDir = getJobOutputDir(jobId);
        return updateSceneInJob(outputDir, sceneIndex, updates);
    }

    reorderScenes(jobId: string, fromIndex: number, toIndex: number) {
        const outputDir = getJobOutputDir(jobId);
        return reorderJobScenes(outputDir, fromIndex, toIndex);
    }

    deleteScene(jobId: string, sceneIndex: number) {
        const outputDir = getJobOutputDir(jobId);
        return deleteJobScene(outputDir, sceneIndex);
    }

    async refineScene(jobId: string, sceneIndex: number, instruction: string) {
        const outputDir = getJobOutputDir(jobId);
        const data = readSceneData(outputDir);
        const scene = getSceneOrThrow(data.scenes, sceneIndex);
        const refined = await refineSceneAI(scene.voiceoverText, scene.searchKeywords, instruction);
        return updateSceneInJob(outputDir, sceneIndex, refined);
    }

    async renderScene(jobId: string, sceneIndex: number) {
        const storage = resolveJobStorage(jobId);
        const data = readSceneData(storage.outputDir);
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
