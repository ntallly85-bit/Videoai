import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderAgenticSlideshow } from '../agentic/orchestrator/render.js';
import type { PipelineResult } from '../agentic/types.js';
import type { AgenticWorkspace } from '../agentic/management/workspace.js';
import { resolveProjectPath, resolvePublicFilePath, resolveWorkspacePath } from '../shared/runtime/paths.js';
import type { RenderContext, Renderer } from './index.js';
import { ffmpegPath } from '../lib/ffmpeg.js';

type LegacyScene = {
    sceneNumber?: number;
    duration?: number;
    visualDescription?: string;
    voiceoverText?: string;
    searchKeywords?: string[];
    visual?: { type?: 'image' | 'video'; localPath?: string; url?: string } | null;
    audioPath?: string;
};

type LegacySceneData = {
    scenes?: LegacyScene[];
    totalDuration?: number;
    orientation?: 'portrait' | 'landscape';
    title?: string;
    showText?: boolean;
    textConfig?: Record<string, unknown>;
};

function resolveExistingMedia(value: string | undefined): string | undefined {
    if (!value) return undefined;
    if (path.isAbsolute(value) && fs.existsSync(value)) return value;

    for (const candidate of [
        (() => {
            try { return resolvePublicFilePath(value); } catch { return undefined; }
        })(),
        (() => {
            try { return resolveProjectPath(value); } catch { return undefined; }
        })(),
    ]) {
        if (candidate && fs.existsSync(candidate)) return candidate;
    }
    return undefined;
}

function buildWorkspace(jobKey: string): AgenticWorkspace {
    const root = resolveWorkspacePath('jobs', `legacy-${jobKey}`);
    const assetsDir = path.join(root, 'assets');
    const workspace: AgenticWorkspace = {
        jobId: `legacy-${jobKey}`,
        root,
        assetsDir,
        imagesDir: path.join(assetsDir, 'images'),
        videosDir: path.join(assetsDir, 'videos'),
        musicDir: path.join(assetsDir, 'music'),
        verificationDir: path.join(root, 'verification'),
        audioDir: path.join(root, 'audio'),
    };
    for (const dir of [workspace.root, workspace.assetsDir, workspace.imagesDir, workspace.videosDir, workspace.musicDir, workspace.verificationDir, workspace.audioDir]) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return workspace;
}

/**
 * Adapts the legacy dashboard scene-data contract to the Agentic FFmpeg
 * renderer. It intentionally keeps the legacy files in place and only maps
 * their fields into the shared renderer contract.
 */
export class FfmpegRenderer implements Renderer {
    readonly kind = 'ffmpeg' as const;

    canRun(): boolean {
        try { ffmpegPath(); return true; } catch { return false; }
    }

    async render(context: RenderContext): Promise<string> {
        const sceneDataPath = path.join(context.outputDir, 'scene-data.json');
        if (!fs.existsSync(sceneDataPath)) {
            throw new Error(`Scene data file not found: ${sceneDataPath}`);
        }

        const data = JSON.parse(fs.readFileSync(sceneDataPath, 'utf8')) as LegacySceneData;
        const scenes = Array.isArray(data.scenes) ? data.scenes : [];
        if (scenes.length === 0) throw new Error('No scenes found in scene-data.json.');

        const jobKey = path.basename(context.outputDir);
        const workspace = buildWorkspace(jobKey);
        const manifestAssets = scenes.map((scene, index) => ({
            kind: scene.visual?.type === 'video' ? 'video' as const : 'image' as const,
            sceneIndex: index,
            candidateIndex: 0,
            localPath: resolveExistingMedia(scene.visual?.localPath) || '',
            url: scene.visual?.url || '',
            source: 'legacy-scene-data',
            keywords: scene.searchKeywords || [scene.visualDescription || 'video'],
            audioPath: resolveExistingMedia(scene.audioPath),
            durationSec: Math.max(0.1, Number(scene.duration) || 4),
        }));
        const planScenes = scenes.map((scene, index) => ({
            sceneNumber: index + 1,
            voiceoverText: scene.voiceoverText || '',
            searchKeywords: scene.searchKeywords || [scene.visualDescription || 'video'],
            visualPreference: scene.visual?.type === 'video' ? 'video' as const : 'image' as const,
            durationSec: Math.max(0.1, Number(scene.duration) || 4),
            localAsset: manifestAssets[index].localPath || undefined,
            personalAudio: manifestAssets[index].audioPath,
        }));
        const audioScenes = manifestAssets
            .filter((asset): asset is typeof asset & { audioPath: string } => Boolean(asset.audioPath))
            .map((asset) => ({
                sceneIndex: asset.sceneIndex,
                audioPath: asset.audioPath,
                durationSec: asset.durationSec,
                captionSegments: [],
            }));
        const result: PipelineResult = {
            backend: 'agent',
            plan: {
                jobId: workspace.jobId,
                title: data.title || jobKey,
                orientation: data.orientation === 'landscape' ? 'landscape' : 'portrait',
                voice: '',
                musicQuery: '',
                scenes: planScenes,
                totalDurationSec: Number(data.totalDuration) || planScenes.reduce((sum, scene) => sum + scene.durationSec, 0),
            },
            workspace,
            candidates: manifestAssets,
            decisions: manifestAssets.map((asset) => ({
                assetId: `${asset.kind}_s${asset.sceneIndex}_c0`,
                kind: asset.kind,
                sceneIndex: asset.sceneIndex,
                decision: 'approved' as const,
                rationale: 'Mapped from legacy scene-data.json.',
                decidedBy: 'system' as const,
                fallbackUsed: !asset.localPath,
            })),
            gate: { pass: true, checks: [] },
            manifest: {
                jobId: workspace.jobId,
                title: data.title || jobKey,
                orientation: data.orientation === 'landscape' ? 'landscape' : 'portrait',
                voice: '',
                musicQuery: '',
                assets: manifestAssets,
                generatedAt: new Date().toISOString(),
            },
            voiceovers: audioScenes.length ? {
                scenes: audioScenes,
                voiceoverDriven: true,
                sidecars: [],
                fallbackUsed: false,
            } : null,
            fullyAgentDriven: false,
        };

        const outputPath = path.join(context.outputDir, 'final-ffmpeg.mp4');
        await renderAgenticSlideshow(result, {
            outPath: outputPath,
            orientation: result.plan.orientation,
            captions: data.showText === false ? 'none' : 'burned',
            burnCaptions: data.showText !== false,
            kenBurns: false,
            shouldCancel: context.shouldCancel,
        });
        return outputPath;
    }
}
