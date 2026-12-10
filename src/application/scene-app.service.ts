import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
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

export class SceneAppService {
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
        const version = String(Date.now());
        const tempParent = resolveProjectPath('workspace', 'tmp');
        fs.mkdirSync(tempParent, { recursive: true });
        const tempRoot = fs.mkdtempSync(path.join(tempParent, `scene-render-${storage.publicId}-`));
        const scenesDir = path.join(storage.workspaceDir, 'render', 'scenes');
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
            const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value ?? '')).digest('hex').slice(0, 16);
            const manifest = {
                sceneId: `scene-${sceneIndex + 1}`,
                sceneVersion: version,
                assetFingerprint: hash(scene.visual ?? scene.localAsset),
                voiceFingerprint: hash(scene.audioPath ?? scene.voiceConfig),
                scriptFingerprint: hash(scene.voiceoverText),
                rendererKind: resolveRendererKind(),
                outputPath,
                durationSec: Number(scene.duration) || 4,
                validatedAt: new Date().toISOString(),
            };
            fs.writeFileSync(`${outputPath}.json`, JSON.stringify(manifest, null, 2));
            return manifest;
        } finally {
            fs.rmSync(tempRoot, { recursive: true, force: true });
        }
    }
}

export const sceneAppService = new SceneAppService();
