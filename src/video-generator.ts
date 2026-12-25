import { parseScript, validateScript } from './lib/script-parser';
import { fetchVisualsForScene, downloadMedia, getVideoMetadata, invalidateCachedVisual } from './lib/visual-fetcher';
import { withTimeout } from './agentic/orchestrator/ffmpeg';
import { bundledImages } from './agentic/media/bundled-media';
import { DEFAULT_VOICE_CONFIG, LANGUAGE_DEFAULTS } from './lib/voice-generator';
import { AudioCaptionSegment } from './lib/voice-types';
import { getAudioDuration, splitAudioFile, generateSilence, applyAutoDucking } from './lib/audio-processor';
import { verifyMedia, verificationPasses, MEDIA_VERIFICATION_ENABLED } from './lib/media-verifier';
import { resolveFreeBackgroundMusic } from './lib/free-music';
import * as fs from 'fs';
import * as path from 'path';
import { logError, logInfo } from './shared/logging/runtime-logging';
import { resolveProjectPath } from './shared/runtime/paths';
import { INPUT_ASSET_ROOT, inputAssetPath } from './lib/path-safety';

import { createPipelineWorkspace, ensurePipelineWorkspace, toPublicRelativePath } from './pipeline-workspace';
import { JobCancellationError } from './lib/job-cancellation';
import { runVoiceStage } from './agentic/production/voice-stage.service';
import {
    createProductionState,
    finishStage,
    saveProductionState,
    startStage,
} from './agentic/production/production-state';
import { PRODUCTION_STAGE_ORDER, type VoiceStatus } from './shared/contracts/production.contract';

const console = {
    log: (...args: unknown[]) => logInfo(...args),
    warn: (...args: unknown[]) => logInfo('[WARNING]', ...args),
    error: (...args: unknown[]) => logError(...args),
};

interface GenerationResult {
    success: boolean;
    outputPath?: string;
    error?: string;
    voiceStatus?: VoiceStatus;
    metadata?: {
        scenes: number;
        duration: number;
        visualsFound: number;
    };
}

interface GenerationOptions {
    onProgress?: (step: string, percent: number, message: string) => void;
    shouldCancel?: () => boolean;
    orientation?: 'portrait' | 'landscape';
    voice?: string;
    title?: string;
    showText?: boolean;
    defaultVideo?: string;
    publicId?: string;
    backgroundMusic?: string;
    personalAudio?: string;
    musicVolume?: number;
    language?: string;
    jobId?: string;
    textConfig?: {
        color?: string;
        fontSize?: number;
        position?: 'top' | 'center' | 'bottom';
        animation?: 'fade' | 'slide' | 'zoom' | 'typewriter' | 'pop';
        background?: 'none' | 'box' | 'glass';
        glow?: boolean;
    };
}

function throwIfCancelled(shouldCancel?: () => boolean): void {
    if (shouldCancel?.()) {
        throw new JobCancellationError();
    }
}

export async function generateVideo(
    script: string,
    outputDir: string = resolveProjectPath('output'),
    options: GenerationOptions = {},
): Promise<GenerationResult> {
    const {
        onProgress,
        orientation = 'portrait',
        title,
        showText = true,
        defaultVideo = 'default.mp4',
        publicId,
        personalAudio,
        musicVolume,
        language,
        jobId,
        textConfig,
        shouldCancel,
    } = options;

    let backgroundMusic = options.backgroundMusic;

    let voice = options.voice;
    if (!voice && language) {
        voice = LANGUAGE_DEFAULTS[language.toLowerCase()];
    }
    if (!voice) {
        voice = DEFAULT_VOICE_CONFIG.voice;
    }

    const totalStartTime = Date.now();
    const workspace = createPipelineWorkspace(outputDir, publicId);

    const reportProgress = (step: string, percent: number, message: string) => {
        throwIfCancelled(shouldCancel);
        onProgress?.(step, percent, message);
        throwIfCancelled(shouldCancel);
    };

    // Declared outside the try so the failure path can record which stage died.
    const production = createProductionState(jobId || publicId || title || 'job');
    const persistProduction = () => {
        try {
            saveProductionState(outputDir, production);
        } catch {
            /* state is diagnostics — never fail the render over it */
        }
    };

    try {
        reportProgress('init', 0, 'Starting video generation');

        const PIPELINE_TIMEOUT_MS = 30 * 60 * 1000;
        const pipelineDeadline = Date.now() + PIPELINE_TIMEOUT_MS;

        // STEP 1: Validate Script
        const step1Start = Date.now();
        reportProgress('validate', 5, 'Validating script');
        startStage(production, 'validate', 'Validating script and inputs');
        validateScript(script, !!personalAudio);
        if (personalAudio) {
            const personalAudioPath = resolveProjectPath('input', 'voiceover', personalAudio);
            if (!fs.existsSync(personalAudioPath)) {
                const message = `Personal audio file not found: ${personalAudio}`;
                finishStage(production, 'validate', 'failed', { error: message });
                persistProduction();
                throw new Error(message);
            }
        }
        finishStage(production, 'validate', 'completed');
        throwIfCancelled(shouldCancel);
        const step1Time = Date.now() - step1Start;

        // STEP 2: Parse Script
        const step2Start = Date.now();
        reportProgress('parse', 10, 'Parsing script into scenes');
        startStage(production, 'analyze', 'Analyzing script');
        const parsed = await parseScript(script);
        throwIfCancelled(shouldCancel);
        finishStage(production, 'analyze', 'completed', { message: `${parsed.scenes.length} scene(s) detected` });

        const hasManualVisuals = parsed.scenes.some((s) => s.localAsset);
        const isMinimalScript =
            parsed.scenes.length === 0 ||
            (!hasManualVisuals && parsed.scenes.every((s) => s.voiceoverText.length < 50));

        if (isMinimalScript && personalAudio) {
            const personalAudioPath = resolveProjectPath('input', 'voiceover', personalAudio);
            let totalDuration = 30;

            if (fs.existsSync(personalAudioPath)) {
                try {
                    totalDuration = await getAudioDuration(personalAudioPath);
                } catch {
                    console.warn('Failed to get audio duration, using 30s default');
                }
            }

            const mediaExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.mov', '.webm', '.gif'];
            let foundAssets: string[] = [];

            if (fs.existsSync(INPUT_ASSET_ROOT)) {
                foundAssets = fs
                    .readdirSync(INPUT_ASSET_ROOT)
                    .filter((file) => mediaExtensions.includes(path.extname(file).toLowerCase()))
                    .sort();
            }

            if (foundAssets.length > 0) {
                parsed.scenes = [];
                const durationPerScene = totalDuration / foundAssets.length;

                foundAssets.forEach((asset, index) => {
                    parsed.scenes.push({
                        sceneNumber: index + 1,
                        duration: durationPerScene,
                        visualDescription: `Slideshow: ${asset}`,
                        voiceoverText: '',
                        searchKeywords: [asset],
                        localAsset: asset,
                    });
                });
            } else if (parsed.scenes.length === 0) {
                parsed.scenes.push({
                    sceneNumber: 1,
                    duration: totalDuration,
                    visualDescription: title || 'Main Scene',
                    voiceoverText: '',
                    searchKeywords: [title || 'video'],
                });
            }

            parsed.totalDuration = totalDuration;
        }

        if (parsed.scenes.length === 0) {
            throw new Error(
                'No scenes could be parsed from the script. Please ensure you have narration text or visual tags.',
            );
        }

        const step2Time = Date.now() - step2Start;

        // STEP 3: Fetch Visuals
        const step3Start = Date.now();
        const videoDir = workspace.videosDir;
        const visualsDir = workspace.visualsDir;
        const visuals: (import('./lib/visual-fetcher').MediaAsset | null)[] = [];

        ensurePipelineWorkspace(workspace);

        const CONCURRENCY = 5;
        // A provider that never answers must not stall the whole pipeline: a
        // scene that cannot be resolved in time falls through to the bundled
        // fallback instead of blocking the render forever (common offline).
        const sceneTimeoutMs = Number(process.env.VISUAL_SCENE_TIMEOUT_MS || 60000);
        const activePromises: Promise<void>[] = [];

        const processScene = async (i: number) => {
            const scene = parsed.scenes[i];
            const progressPercent = 15 + Math.floor((i / parsed.scenes.length) * 35);
            reportProgress('visuals', progressPercent, `Downloading video ${i + 1}/${parsed.scenes.length}`);
            throwIfCancelled(shouldCancel);

            try {
                let visual: any = null;

                if (scene.localAsset) {
                    const assetsDir = inputAssetPath();
                    const sourcePath = path.join(assetsDir, scene.localAsset);
                    const ext = path.extname(scene.localAsset).toLowerCase();
                    const isVideo = ['.mp4', '.mov', '.webm', '.m4v'].includes(ext);
                    const targetPath = path.join(visualsDir, scene.localAsset);

                    if (fs.existsSync(sourcePath)) {
                        if (!fs.existsSync(targetPath)) {
                            fs.copyFileSync(sourcePath, targetPath);
                        }

                        visual = {
                            type: isVideo ? 'video' : 'image',
                            url: `local://${scene.localAsset}`,
                            width: orientation === 'landscape' ? 1920 : 1080,
                            height: orientation === 'landscape' ? 1080 : 1920,
                            localPath: toPublicRelativePath(targetPath),
                        };

                        if (isVideo) {
                            const videoMetadata = await getVideoMetadata(targetPath);
                            visual.videoDuration = videoMetadata.durationSeconds;
                            visual.videoTrimAfterFrames = videoMetadata.trimAfterFrames;
                        }
                    }
                }

                if (!visual) {
                    visual = await fetchVisualsForScene(scene.searchKeywords, true, orientation, scene.voiceoverText);

                    if (visual && visual.type === 'video') {
                        try {
                            const filename = `scene_${i + 1}.mp4`;
                            const downloadResult = await downloadMedia(visual.url, videoDir, filename);
                            if (downloadResult.videoTrimAfterFrames && downloadResult.videoTrimAfterFrames < 5) {
                                throw new Error(`Downloaded video clip is too short to render reliably: ${filename}`);
                            }
                            visual.localPath = toPublicRelativePath(downloadResult.path);
                            visual.videoDuration = downloadResult.videoDuration;
                            visual.videoTrimAfterFrames = downloadResult.videoTrimAfterFrames;

                            if (MEDIA_VERIFICATION_ENABLED) {
                                const verification = await verifyMedia(downloadResult.path, scene.searchKeywords);
                                if (!verificationPasses(verification)) {
                                    invalidateCachedVisual(scene.searchKeywords, orientation);
                                    try {
                                        fs.unlinkSync(downloadResult.path);
                                    } catch {
                                        /* ignore — cleanup */
                                    }
                                    throw new Error(`Visual verification failed for ${filename}`);
                                }
                            }
                        } catch (err: any) {
                            invalidateCachedVisual(scene.searchKeywords, orientation);
                            visual = null;
                        }
                    }
                }

                if (!visual) {
                    const fallbackPathInput = inputAssetPath(defaultVideo);
                    const fallbackPathVisuals = path.join(visualsDir, defaultVideo);

                    if (fs.existsSync(fallbackPathInput)) {
                        if (!fs.existsSync(fallbackPathVisuals)) {
                            fs.copyFileSync(fallbackPathInput, fallbackPathVisuals);
                        }
                        const isImage = /\.(jpg|jpeg|png|webp|gif)$/i.test(defaultVideo);
                        visual = {
                            type: isImage ? 'image' : 'video',
                            url: `local://${defaultVideo}`,
                            width: orientation === 'landscape' ? 1920 : 1080,
                            height: orientation === 'landscape' ? 1080 : 1920,
                            localPath: toPublicRelativePath(fallbackPathVisuals),
                        };
                        if (!isImage) {
                            const videoMetadata = await getVideoMetadata(fallbackPathVisuals);
                            visual.videoDuration = videoMetadata.durationSeconds;
                            visual.videoTrimAfterFrames = videoMetadata.trimAfterFrames;
                        }
                    }
                }

                if (!visual) {
                    const imageFallback = await fetchVisualsForScene(
                        scene.searchKeywords,
                        false,
                        orientation,
                        scene.voiceoverText,
                    );
                    const imageFallbackSingle = Array.isArray(imageFallback)
                        ? imageFallback[0]
                        : imageFallback;
                    visual = imageFallbackSingle?.type === 'image' ? imageFallbackSingle : null;
                }

                if (visual?.type === 'video' && !visual.localPath) {
                    visual = null;
                }

                visuals[i] = visual;
                throwIfCancelled(shouldCancel);
            } catch (err: any) {
                visuals[i] = null;
                throwIfCancelled(shouldCancel);
            }
        };

        for (let i = 0; i < parsed.scenes.length; i++) {
            const p = withTimeout(processScene(i), sceneTimeoutMs, `visual fetch for scene ${i + 1}`)
                .catch(() => {
                    visuals[i] = null;
                })
                .then(() => {
                    activePromises.splice(activePromises.indexOf(p), 1);
                });
            activePromises.push(p);
            if (activePromises.length >= CONCURRENCY) {
                await Promise.race(activePromises);
            }
        }
        await Promise.all(activePromises);

        // Offline safety net: a scene that resolved to nothing still gets frames,
        // because the bundled pack ships with the repo (no provider, no network).
        const bundledFallbacks = bundledImages();
        if (bundledFallbacks.length > 0) {
            for (let i = 0; i < visuals.length; i += 1) {
                if (visuals[i]) continue;
                const asset = bundledFallbacks[i % bundledFallbacks.length];
                const target = path.join(visualsDir, `fallback_${i + 1}${path.extname(asset.path)}`);
                try {
                    if (!fs.existsSync(target)) fs.copyFileSync(asset.path, target);
                    visuals[i] = {
                        type: 'image',
                        url: `local://${path.basename(target)}`,
                        width: 1920,
                        height: 1080,
                        localPath: toPublicRelativePath(target),
                    };
                } catch {
                    /* keep null — the renderer will report the missing visual */
                }
            }
        }

        const visualsFound = visuals.filter((v) => v !== null).length;
        production.images = {
            total: parsed.scenes.length,
            succeeded: visualsFound,
            failed: parsed.scenes.length - visualsFound,
        };
        finishStage(
            production,
            'images',
            visualsFound > 0 ? 'completed' : 'failed',
            {
                message: `${visualsFound}/${parsed.scenes.length} scene visual(s) ready`,
                error: visualsFound === 0 ? 'No scene visual could be produced or fetched.' : undefined,
            },
        );
        finishStage(production, 'image_validation', visualsFound > 0 ? 'completed' : 'failed');
        finishStage(production, 'prompts', 'completed');
        finishStage(production, 'plan', 'completed');
        persistProduction();
        const step3Time = Date.now() - step3Start;

        // Publish a partial manifest so the dashboard can preview visuals while
        // voiceover generation and final scene assembly are still running.
        const partialSceneData = {
            scenes: parsed.scenes.map((scene, index) => ({
                ...scene,
                visual: visuals[index],
            })),
            totalDuration: parsed.scenes.reduce((total, scene) => total + (Number(scene.duration) || 0), 0),
            partial: true,
            updatedAt: new Date().toISOString(),
        };
        fs.writeFileSync(path.join(outputDir, 'scene-data.json'), JSON.stringify(partialSceneData, null, 2));

        // STEP 4: Generate Voiceovers
        const step4Start = Date.now();
        reportProgress('audio', 55, 'Generating voiceovers');
        const audioDir = workspace.audioDir;

        let audioFiles: Map<number, { path: string; duration: number; captionSegments?: AudioCaptionSegment[] }>;
        let voiceStatus: VoiceStatus;

        startStage(production, 'voice', 'Generating voiceover');
        if (personalAudio) {
            reportProgress('audio', 55, 'Processing personal audio recording');
            const personalAudioPath = resolveProjectPath('input', 'voiceover', personalAudio);
            const totalDuration = await getAudioDuration(personalAudioPath);
            const durationPerScene = totalDuration / parsed.scenes.length;
            const durations = parsed.scenes.map(() => durationPerScene);
            audioFiles = await splitAudioFile(personalAudioPath, durations, audioDir);
            voiceStatus = 'completed';
            finishStage(production, 'voice', 'completed', { message: 'Personal recording split across scenes.' });
        } else {
            // Voice is an independent stage: an unavailable engine or a failing
            // provider yields status + silence, never a failed job.
            const voiceResult = await runVoiceStage({
                scenes: parsed.scenes,
                audioDir,
                config: { ...DEFAULT_VOICE_CONFIG, voice: voice || DEFAULT_VOICE_CONFIG.voice, language },
            });
            audioFiles = voiceResult.audioFiles;
            voiceStatus = voiceResult.status;
            finishStage(
                production,
                'voice',
                voiceStatus === 'completed' || voiceStatus === 'partial'
                    ? 'completed'
                    : voiceStatus === 'skipped'
                      ? 'skipped'
                      : voiceStatus,
                { message: voiceResult.detail, error: voiceResult.error },
            );
            if (voiceStatus !== 'completed') {
                reportProgress('audio', 55, `Voiceover ${voiceStatus} — continuing without narration`);
            }
        }
        production.voiceStatus = voiceStatus;
        persistProduction();

        // Background Music & Auto-Ducking
        let resolvedMusicPath: string | undefined = undefined;
        if (!backgroundMusic) {
            try {
                const freeMusic = await resolveFreeBackgroundMusic({
                    query: title || parsed.videoStyle || 'ambient lofi',
                });
                if (freeMusic) {
                    // resolveFreeBackgroundMusic already returns a fully-resolved
                    // absolute path under input/bgm/__auto__/. Re-wrapping it as
                    // `bgm/__auto__/<name>` would double the prefix
                    // (input/bgm/bgm/__auto__/...) and break the lookup below.
                    backgroundMusic = freeMusic.localPath;
                }
            } catch (musicErr: any) {
                console.warn(`[AUTO-MUSIC] Skipped (non-fatal): ${musicErr?.message || musicErr}`);
            }
        }
        if (backgroundMusic) {
            const musicInputPath = resolveProjectPath('input', 'bgm', backgroundMusic);
            if (fs.existsSync(musicInputPath)) {
                reportProgress('audio', 80, 'Applying auto-ducking to background music');

                const duckingVoicePaths: string[] = [];
                for (let i = 0; i < parsed.scenes.length; i++) {
                    const scene = parsed.scenes[i];
                    const audioResult = audioFiles.get(scene.sceneNumber);
                    const actualDuration = audioResult?.duration || scene.duration;
                    if (audioResult?.path) {
                        duckingVoicePaths.push(audioResult.path);
                    } else {
                        const silencePath = await generateSilence(actualDuration, audioDir, scene.sceneNumber);
                        duckingVoicePaths.push(silencePath);
                    }
                }

                try {
                    const duckedBgmPath = await applyAutoDucking(musicInputPath, duckingVoicePaths, audioDir);
                    resolvedMusicPath = toPublicRelativePath(duckedBgmPath);
                } catch (duckError: any) {
                    const targetPath = path.join(audioDir, backgroundMusic);
                    fs.copyFileSync(musicInputPath, targetPath);
                    resolvedMusicPath = toPublicRelativePath(targetPath);
                }
            }
        }

        const step4Time = Date.now() - step4Start;

        // STEP 5: Save Scene Data
        const step5Start = Date.now();
        reportProgress('prepare', 90, 'Preparing scene data');

        let totalActualDuration = 0;
        const scenesWithAudio = parsed.scenes.map((scene, index) => {
            const audioResult = audioFiles.get(scene.sceneNumber);
            const actualDuration = audioResult?.duration || scene.duration;
            totalActualDuration += actualDuration;
            return {
                ...scene,
                duration: actualDuration,
                visual: visuals[index],
                audioPath: audioResult?.path ? toPublicRelativePath(audioResult.path) : undefined,
                captionSegments:
                    audioResult?.captionSegments && audioResult.captionSegments.length > 0
                        ? audioResult.captionSegments
                        : undefined,
            };
        });

        const sceneData = {
            scenes: scenesWithAudio,
            totalDuration: totalActualDuration,
            style: parsed.videoStyle,
            orientation,
            title,
            showText,
            textConfig,
            backgroundMusic: resolvedMusicPath,
            musicVolume: typeof musicVolume === 'number' ? musicVolume : undefined,
            assetNamespace: workspace.publicNamespace,
            voiceStatus,
        };

        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        const dataPath = path.join(outputDir, 'scene-data.json');
        const jsonData = JSON.stringify(sceneData, null, 2);
        fs.writeFileSync(dataPath, jsonData);
        finishStage(production, 'scenes', 'completed', {
            message: `${scenesWithAudio.length} scene(s), ${totalActualDuration.toFixed(1)}s total`,
        });
        finishStage(production, 'sync', 'completed');
        finishStage(production, 'sfx', 'skipped', {
            message: 'Sound effects are applied by the renderer when configured.',
        });
        persistProduction();

        const step5Time = Date.now() - step5Start;

        // STEP 6: Generate Metadata
        const step6Start = Date.now();
        reportProgress('metadata', 95, 'Generating metadata');

        const sentences = parsed.scenes
            .map((s) => s.voiceoverText)
            .join(' ')
            .split('. ');
        let description = sentences.slice(0, 3).join('. ') + (sentences.length > 3 ? '.' : '');

        const uniqueKeywords = new Set<string>();
        parsed.scenes.forEach((scene) => {
            scene.searchKeywords.forEach((k) => uniqueKeywords.add(k.replace(/\s+/g, '').toLowerCase()));
        });
        uniqueKeywords.add('ai');
        uniqueKeywords.add('future');
        uniqueKeywords.add('technology');

        let hashtags = Array.from(uniqueKeywords)
            .map((k) => `#${k}`)
            .join(' ');

        try {
            const { generateMetadataAI } = await import('./services/ai.service.js');
            const aiMeta = await generateMetadataAI(title || 'Video', parsed.scenes);
            if (aiMeta.description) description = aiMeta.description;
            if (aiMeta.hashtags) hashtags = aiMeta.hashtags;
        } catch {
            // AI unavailable — fall back to the mechanical defaults above
        }

        const metadataContent = `${title || 'Video'}\n\n${description}\n\n${hashtags}`;
        const safeTitle = (title || 'video').replace(/[<>:"/\\|?*]/g, '').trim();
        const metadataPath = path.join(outputDir, `${safeTitle} details.txt`);
        fs.writeFileSync(metadataPath, metadataContent);

        const step6Time = Date.now() - step6Start;

        // Complete
        reportProgress('complete', 100, 'Pre-processing complete');

        return {
            success: true,
            outputPath: dataPath,
            voiceStatus,
            metadata: {
                scenes: parsed.scenes.length,
                duration: parsed.totalDuration,
                visualsFound,
            },
        };
    } catch (error: any) {
        const totalTime = Date.now() - totalStartTime;
        console.error(`Video generation failed after ${totalTime}ms: ${error.message}`);
        const failedStage = PRODUCTION_STAGE_ORDER.find((id) => production.stages[id].state === 'running');
        if (failedStage) finishStage(production, failedStage, 'failed', { error: error.message });
        persistProduction();
        onProgress?.('error', 0, error.message);
        return {
            success: false,
            error: error.message,
        };
    }
}

export { deleteJobScene, reorderJobScenes, updateSceneInJob } from './infrastructure/pipeline/scene-editor';
