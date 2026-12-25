/**
 * voice-retry.service.ts — regenerate ONLY the narration for an existing job.
 *
 * The expensive, slow-to-replace work (scene images) is read from
 * `scene-data.json` and written back untouched; only `audioPath`, per-scene
 * `duration`, `captionSegments`, `totalDuration` and `voiceStatus` change. This
 * is what makes "the video rendered but the voice failed" recoverable without
 * paying for a second image generation pass.
 */
import * as fs from 'fs';
import * as path from 'path';
import { runVoiceStage, type VoiceStageDeps } from './voice-stage.service.js';
import { toPublicRelativePath } from '../../pipeline-workspace.js';
import type { Scene } from '../../lib/script-parser.js';
import type { VoiceConfig } from '../../lib/voice-types.js';
import type { VoiceStatus } from '../../shared/contracts/production.contract.js';

export const SCENE_DATA_FILE = 'scene-data.json';

type StoredScene = Omit<Partial<Scene>, 'captionSegments'> & {
    sceneNumber: number;
    visual?: unknown;
    audioPath?: string;
    captionSegments?: Scene['captionSegments'];
};

interface StoredSceneData {
    scenes?: StoredScene[];
    voiceStatus?: VoiceStatus;
    [key: string]: unknown;
}

export interface VoiceRetryResult {
    ok: boolean;
    status: VoiceStatus;
    produced: number;
    expected: number;
    detail?: string;
    error?: string;
}

/**
 * Public-relative path for the renderer. Audio written outside the workspace
 * (tests, imported recordings) still gets a usable relative path instead of
 * aborting a retry that already produced audio.
 */
function safePublicPath(file: string, outputDir: string): string {
    try {
        return toPublicRelativePath(file);
    } catch {
        return path.relative(outputDir, file).split(path.sep).join('/');
    }
}

function readSceneData(outputDir: string): StoredSceneData | null {
    const file = path.join(outputDir, SCENE_DATA_FILE);
    if (!fs.existsSync(file)) return null;
    try {
        return JSON.parse(fs.readFileSync(file, 'utf-8')) as StoredSceneData;
    } catch {
        return null;
    }
}

/**
 * Re-run the voice stage for a job and patch `scene-data.json` in place.
 * Never throws for voice-provider reasons; throws only when there is no scene
 * data to patch.
 */
export async function retryVoiceForJob(
    outputDir: string,
    config: VoiceConfig,
    deps?: VoiceStageDeps,
): Promise<VoiceRetryResult> {
    const data = readSceneData(outputDir);
    if (!data || !Array.isArray(data.scenes) || data.scenes.length === 0) {
        throw new Error(`No ${SCENE_DATA_FILE} with scenes found in ${outputDir}`);
    }

    const scenes: Scene[] = data.scenes.map((scene, index) => ({
        sceneNumber: Number(scene.sceneNumber) || index + 1,
        duration: Number(scene.duration) || 3,
        visualDescription: String(scene.visualDescription ?? ''),
        voiceoverText: String(scene.voiceoverText ?? ''),
        searchKeywords: Array.isArray(scene.searchKeywords) ? scene.searchKeywords : [],
    }));

    const stage = await runVoiceStage({
        scenes,
        audioDir: path.join(outputDir, 'audio'),
        config: { ...config, allowUnavailable: true },
        deps,
    });

    if (stage.produced > 0) {
        let totalDuration = 0;
        data.scenes = data.scenes.map((scene, index) => {
            const audio = stage.audioFiles.get(scenes[index].sceneNumber);
            const duration = audio?.duration || Number(scene.duration) || 3;
            totalDuration += duration;
            return {
                ...scene,
                duration,
                audioPath: audio?.path ? safePublicPath(audio.path, outputDir) : scene.audioPath,
                captionSegments:
                    audio?.captionSegments && audio.captionSegments.length > 0
                        ? audio.captionSegments
                        : scene.captionSegments,
            };
        });
        data.totalDuration = totalDuration;
    }

    data.voiceStatus = stage.status;
    fs.writeFileSync(path.join(outputDir, SCENE_DATA_FILE), JSON.stringify(data, null, 2));

    return {
        ok: stage.produced > 0,
        status: stage.status,
        produced: stage.produced,
        expected: stage.expected,
        detail: stage.detail,
        error: stage.error,
    };
}
