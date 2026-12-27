import { parseScript, validateScript } from './lib/script-parser';
import { getVideoMetadata, type MediaAsset } from './lib/visual-fetcher';
import { generateVoiceovers, DEFAULT_VOICE_CONFIG, LANGUAGE_DEFAULTS } from './lib/voice-generator';
import { AudioCaptionSegment } from './lib/voice-types';
import { getAudioDuration, splitAudioFile, generateSilence, applyAutoDucking } from './lib/audio-processor';
import { resolveFreeBackgroundMusic } from './lib/free-music';
import * as fs from 'fs';
import * as path from 'path';
import { logError, logInfo } from './shared/logging/runtime-logging';
import { resolveProjectPath, resolveWorkspacePath } from './shared/runtime/paths';
import { INPUT_ASSET_ROOT, inputAssetPath } from './lib/path-safety';

import { createPipelineWorkspace, ensurePipelineWorkspace, toPublicRelativePath } from './pipeline-workspace';
import { JobCancellationError } from './lib/job-cancellation';
import { runAbortableStage, withDeadline } from './lib/with-deadline';
import { studioSettingsRepository } from './infrastructure/persistence/studio-settings-repository';
import { writeSceneDataFile } from './lib/scene-data-storage';
import { buildGenPrompt, generateSceneImage } from './lib/gen-image';
import { buildVideoGenPrompt, generateSceneVideo, isVideoGenEnabled } from './lib/gen-video';
import { isSafeDevelopmentMode } from './shared/runtime/safe-development-mode';

const console = {
    log: (...args: unknown[]) => logInfo(...args),
    warn: (...args: unknown[]) => logInfo('[WARNING]', ...args),
    error: (...args: unknown[]) => logError(...args),
};

interface GenerationResult {
    success: boolean;
    outputPath?: string;
    error?: string;
    audioStatus?: 'available' | 'unavailable' | 'failed';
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
    voiceProvider?: 'edge-tts' | 'elevenlabs' | 'voicebox' | 'openai-local' | 'xtts';
    voiceModel?: string;
    channelId?: string;
    title?: string;
    showText?: boolean;
    defaultVideo?: string;
    publicId?: string;
    backgroundMusic?: string;
    personalAudio?: string;
    musicVolume?: number;
    language?: string;
    /** Attempt the video-generation engine for scenes (image generation stays the default). */
    preferVideo?: boolean;
    /** Explicit image-generation provider (overrides the studio media setting). */
    imageProviderId?: string;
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
        publicId,
        personalAudio,
        musicVolume,
        language,
        textConfig,
        shouldCancel,
        preferVideo = false,
    } = options;

    let backgroundMusic = options.backgroundMusic;

    const studioSettings = studioSettingsRepository.get();
    const imageProviderId = options.imageProviderId || studioSettings.media.imageProviderId || undefined;
    const savedAudioSettings = studioSettings.audio;
    const activeChannelId = options.channelId || studioSettings.identity.channelId || undefined;
    const channelVoice = activeChannelId
        ? savedAudioSettings.savedVoices.find((profile) => profile.channelId === activeChannelId)
        : undefined;
    let voice = options.voice || channelVoice?.voice || savedAudioSettings.voice;
    if (!voice && language) {
        voice = LANGUAGE_DEFAULTS[language.toLowerCase()];
    }
    if (!voice) {
        voice = DEFAULT_VOICE_CONFIG.voice;
    }

    const totalStartTime = Date.now();
    const PIPELINE_TIMEOUT_MS = 30 * 60 * 1000;
    const pipelineDeadline = totalStartTime + PIPELINE_TIMEOUT_MS;
    const workspace = createPipelineWorkspace(outputDir, publicId);
    const jobId = publicId || path.basename(path.resolve(outputDir));
    const runStage = <T>(stage: string, timeoutMs: number, operation: (signal: AbortSignal) => Promise<T>) =>
        runAbortableStage({
            jobId,
            stage,
            timeoutMs: Math.max(1, Math.min(timeoutMs, pipelineDeadline - Date.now())),
            shouldCancel: () => Boolean(shouldCancel?.()),
            operation,
        });

    const reportProgress = (step: string, percent: number, message: string) => {
        throwIfCancelled(shouldCancel);
        if (Date.now() >= pipelineDeadline) {
            throw new Error(`Pipeline deadline exceeded during ${step}.`);
        }
        onProgress?.(step, percent, message);
        throwIfCancelled(shouldCancel);
    };

    let audioStatus: 'available' | 'unavailable' | 'failed' = 'unavailable';

    try {
        reportProgress('init', 0, 'Starting video generation');

        // STEP 1: Validate Script
        const step1Start = Date.now();
        reportProgress('validate', 5, 'Validating script');
        validateScript(script, !!personalAudio);
        throwIfCancelled(shouldCancel);
        const step1Time = Date.now() - step1Start;

        // STEP 2: Parse Script
        const step2Start = Date.now();
        reportProgress('parse', 10, 'Parsing script into scenes');
        const parsed = await withDeadline(() => parseScript(script), pipelineDeadline, 'script analysis');
        throwIfCancelled(shouldCancel);

        const hasManualVisuals = parsed.scenes.some((s) => s.localAsset);
        const isMinimalScript =
            parsed.scenes.length === 0 ||
            (!hasManualVisuals && parsed.scenes.every((s) => s.voiceoverText.length < 50));

        if (isMinimalScript && personalAudio) {
            const personalAudioPath = resolveProjectPath('input', 'voiceover', personalAudio);
            let totalDuration = 30;

            if (fs.existsSync(personalAudioPath)) {
                try {
                    totalDuration = await withDeadline(() => getAudioDuration(personalAudioPath), pipelineDeadline, 'personal audio probe');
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

        // STEP 3: Generate or reuse explicitly supplied local visuals.
        const step3Start = Date.now();
        const videoDir = workspace.videosDir;
        const visualsDir = workspace.visualsDir;
        let previousScenes: any[] = [];
        const previousManifestPath = path.join(outputDir, 'scene-data.json');
        if (fs.existsSync(previousManifestPath)) {
            try {
                const previousManifest = JSON.parse(fs.readFileSync(previousManifestPath, 'utf8'));
                if (Array.isArray(previousManifest.scenes)) previousScenes = previousManifest.scenes;
            } catch {
                // Ignore an unreadable old manifest; regenerate and persist atomically.
            }
        }
        // Attachments are explicit user intent, so they survive a re-run of the
        // generation stage: a scene that was bound to an uploaded file keeps it
        // even though the script is parsed again. Deprecated/cleared attachments
        // are absent from the manifest and therefore not restored.
        if (previousScenes.length > 0) {
            parsed.scenes.forEach((scene, index) => {
                const previous = previousScenes[index];
                if (!scene.localAsset && previous?.sceneNumber === scene.sceneNumber && typeof previous.localAsset === 'string' && previous.localAsset) {
                    scene.localAsset = previous.localAsset;
                }
            });
        }
        const previousSceneFor = parsed.scenes.map((scene, index) => {
            const previous = previousScenes[index];
            const matches = previous && previous.sceneNumber === scene.sceneNumber
                && previous.voiceoverText === scene.voiceoverText
                && previous.visualDescription === scene.visualDescription
                && JSON.stringify(previous.searchKeywords || []) === JSON.stringify(scene.searchKeywords || [])
                && previous.localAsset === scene.localAsset;
            return matches ? previous : undefined;
        });
        const visuals: (MediaAsset | null)[] = [];
        const visualStates = parsed.scenes.map(() => ({
            status: 'not_started' as 'not_started' | 'creating' | 'completed' | 'failed',
            attempts: 0,
            error: undefined as string | undefined,
            origin: undefined as 'generated' | 'local' | undefined,
        }));

        ensurePipelineWorkspace(workspace);

        const persistPartialSceneData = () => writeSceneDataFile(outputDir, {
            scenes: parsed.scenes.map((scene, index) => ({
                ...scene,
                visual: visuals[index] || undefined,
                visualStatus: visualStates[index].status,
                visualAttempts: visualStates[index].attempts,
                visualError: visualStates[index].error,
                visualOrigin: visualStates[index].origin,
            })),
            totalDuration: parsed.scenes.reduce((total, scene) => total + (Number(scene.duration) || 0), 0),
            style: parsed.videoStyle,
            orientation,
            title,
            showText,
            textConfig,
            partial: true,
            updatedAt: new Date().toISOString(),
            assetNamespace: workspace.publicNamespace,
        });

        // Create a recoverable manifest before any scene generation begins.
        persistPartialSceneData();

        const CONCURRENCY = 5;
        const activePromises: Promise<void>[] = [];

        const processScene = async (i: number) => {
            const scene = parsed.scenes[i];
            const progressPercent = 15 + Math.floor((visualStates.filter((state) => state.status === 'completed').length / parsed.scenes.length) * 35);
            reportProgress('visuals', progressPercent, `Preparing generated scene ${i + 1}/${parsed.scenes.length}`);
            throwIfCancelled(shouldCancel);

            try {
                let visual: MediaAsset | null = null;

                const previous = previousSceneFor[i];
                if (!scene.localAsset && previous?.visualOrigin === 'generated' && previous.visualStatus === 'completed'
                    && previous.visual?.localPath && typeof previous.visual.localPath === 'string') {
                    const storedPath = resolveWorkspacePath(...previous.visual.localPath.split(/[\\/]+/));
                    if (fs.existsSync(storedPath) && fs.statSync(storedPath).size > 0) {
                        const storedVisual = { ...previous.visual, localPath: toPublicRelativePath(storedPath) } as MediaAsset;
                        if (storedVisual.type === 'video') {
                            const videoMetadata = await runStage(`ffprobe-reused-scene-${i + 1}`, 30_000, (signal) =>
                                getVideoMetadata(storedPath, undefined, signal),
                            );
                            storedVisual.videoDuration = videoMetadata.durationSeconds;
                            storedVisual.videoTrimAfterFrames = videoMetadata.trimAfterFrames;
                        }
                        visual = storedVisual;
                        visualStates[i].attempts = Number(previous.visualAttempts) || 0;
                        visualStates[i].origin = 'generated';
                    }
                }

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
                        visualStates[i].origin = 'local';

                        if (isVideo) {
                            const videoMetadata = await runStage(`ffprobe-scene-${i + 1}`, 30_000, (signal) =>
                                getVideoMetadata(targetPath, undefined, signal),
                            );
                            visual.videoDuration = videoMetadata.durationSeconds;
                            visual.videoTrimAfterFrames = videoMetadata.trimAfterFrames;
                        }
                    }
                }

                if (!visual) {
                    const scenePrompt = buildGenPrompt(
                        scene.searchKeywords,
                        scene.voiceoverText || scene.visualDescription,
                        orientation,
                    );

                    // Image generation is the primary, per-scene path. The video
                    // engine is only tried when explicitly requested AND available.
                    if (preferVideo && isVideoGenEnabled()) {
                        const generatedVideoPath = await runStage(`scene-video-generation-${i + 1}`, 15 * 60_000, () =>
                            generateSceneVideo({
                                prompt: buildVideoGenPrompt(scene.searchKeywords, scene.voiceoverText || scene.visualDescription, orientation, scene.duration),
                                outDir: videoDir,
                                filename: `scene_${i + 1}.mp4`,
                                orientation,
                                durationSec: scene.duration,
                            }),
                        );
                        if (generatedVideoPath && fs.existsSync(generatedVideoPath) && fs.statSync(generatedVideoPath).size > 0) {
                            const videoMetadata = await runStage(`ffprobe-generated-scene-${i + 1}`, 30_000, (signal) =>
                                getVideoMetadata(generatedVideoPath, undefined, signal),
                            );
                            visual = {
                                type: 'video',
                                url: `local://scene_${i + 1}.mp4`,
                                width: orientation === 'landscape' ? 1920 : 1080,
                                height: orientation === 'landscape' ? 1080 : 1920,
                                localPath: toPublicRelativePath(generatedVideoPath),
                                videoDuration: videoMetadata.durationSeconds,
                                videoTrimAfterFrames: videoMetadata.trimAfterFrames,
                            };
                            visualStates[i].origin = 'generated';
                        }
                    }

                    if (!visual) {
                        const generatedImagePath = await runStage(`scene-image-generation-${i + 1}`, 10 * 60_000, () =>
                            generateSceneImage({
                                prompt: scenePrompt,
                                outDir: visualsDir,
                                filename: `scene_${i + 1}.png`,
                                orientation,
                                providerId: imageProviderId,
                                strict: true,
                            }),
                        );
                        if (!generatedImagePath || !fs.existsSync(generatedImagePath) || fs.statSync(generatedImagePath).size === 0) {
                            throw new Error('The configured image generator did not produce a usable scene asset.');
                        }
                        visual = {
                            type: 'image',
                            url: `local://scene_${i + 1}.png`,
                            width: orientation === 'landscape' ? 1920 : 1080,
                            height: orientation === 'landscape' ? 1080 : 1920,
                            localPath: toPublicRelativePath(generatedImagePath),
                        };
                        visualStates[i].origin = 'generated';
                    }
                }

                if (visual?.type === 'video' && !visual.localPath) {
                    visual = null;
                }

                visuals[i] = visual;
                if (!visual) throw new Error('No generated or explicitly supplied local asset is available for this scene.');
                visualStates[i] = {
                    status: 'completed',
                    attempts: visualStates[i].attempts,
                    error: undefined,
                    origin: visualStates[i].origin,
                };
                persistPartialSceneData();
                throwIfCancelled(shouldCancel);
            } catch (err: any) {
                visuals[i] = null;
                visualStates[i] = {
                    status: 'failed',
                    attempts: visualStates[i].attempts,
                    error: err instanceof Error ? err.message : String(err),
                    origin: visualStates[i].origin,
                };
                persistPartialSceneData();
                throwIfCancelled(shouldCancel);
                throw err instanceof Error ? err : new Error(String(err));
            }
        };

        const processSceneWithRetries = async (i: number): Promise<void> => {
            let lastError: unknown;
            const maxAttempts = 3;
            const previousAttempts = Number(previousSceneFor[i]?.visualAttempts) || 0;
            for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
                visualStates[i].attempts = previousAttempts + attempt;
                visualStates[i].status = 'creating';
                visualStates[i].error = undefined;
                persistPartialSceneData();
                try {
                    await processScene(i);
                    if (visuals[i]) return;
                    lastError = new Error('No usable image or video asset was found.');
                } catch (error) {
                    lastError = error;
                    throwIfCancelled(shouldCancel);
                }
                if (attempt < maxAttempts) {
                    reportProgress('visuals', 15 + Math.floor((visualStates.filter((state) => state.status === 'completed').length / parsed.scenes.length) * 35), `Retrying scene ${i + 1} (${attempt + 1}/${maxAttempts})`);
                    await new Promise((resolve) => setTimeout(resolve, Math.min(1000, 250 * (2 ** (attempt - 1)))));
                }
            }
            const detail = lastError instanceof Error ? lastError.message : String(lastError || 'No asset found.');
            throw new Error(`Scene ${i + 1} failed to obtain a visual after ${maxAttempts} attempts: ${detail}`);
        };

        for (let i = 0; i < parsed.scenes.length; i++) {
            const p = processSceneWithRetries(i)
                .catch((err: any) => {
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
        throwIfCancelled(shouldCancel);

        const visualsFound = visuals.filter((v) => v !== null).length;
        const step3Time = Date.now() - step3Start;

        if (visualsFound !== parsed.scenes.length) {
            const missingScenes = visuals
                .map((visual, index) => visual ? null : index + 1)
                .filter((scene): scene is number => scene !== null);
            const reasons = missingScenes
                .map((sceneNumber) => {
                    const reason = visualStates[sceneNumber - 1]?.error;
                    return reason ? `scene ${sceneNumber}: ${reason}` : `scene ${sceneNumber}: no reason recorded`;
                })
                .join(' | ');
            reportProgress('visuals', 50, `Visual generation failed — ${reasons}`);
            throw new Error(`Visual assets are missing for required scenes: ${missingScenes.join(', ')}. ${reasons}`);
        }

        // The dashboard can now preview each generated scene before audio/render.
        persistPartialSceneData();

        // STEP 4: Generate Voiceovers
        const step4Start = Date.now();
        reportProgress('audio', 55, 'Generating voiceovers');
        const audioDir = workspace.audioDir;

        let audioFiles = new Map<number, { path: string; duration: number; captionSegments?: AudioCaptionSegment[] }>();

        try {
            if (isSafeDevelopmentMode() && !personalAudio) {
                audioStatus = 'unavailable';
                reportProgress('audio', 70, 'Safe Development Mode: skipping external voice generation');
            } else if (personalAudio) {
                reportProgress('audio', 55, 'Processing personal audio recording');
                const personalAudioPath = resolveProjectPath('input', 'voiceover', personalAudio);

                if (!fs.existsSync(personalAudioPath)) {
                    throw new Error(`Personal audio file not found: ${personalAudio}`);
                }

                const totalDuration = await withDeadline(
                    () => getAudioDuration(personalAudioPath),
                    pipelineDeadline,
                    'personal audio duration',
                );
                const durationPerScene = totalDuration / parsed.scenes.length;
                const durations = parsed.scenes.map(() => durationPerScene);
                audioFiles = await withDeadline(
                    () => splitAudioFile(personalAudioPath, durations, audioDir),
                    pipelineDeadline,
                    'personal audio splitting',
                );
            } else {
                const voiceConfig = {
                    ...DEFAULT_VOICE_CONFIG,
                    voice: voice || DEFAULT_VOICE_CONFIG.voice,
                    language: language || channelVoice?.language || savedAudioSettings.language,
                    provider: options.voiceProvider || (channelVoice?.provider as typeof DEFAULT_VOICE_CONFIG.provider) || savedAudioSettings.provider,
                    model: options.voiceModel || channelVoice?.model || savedAudioSettings.model,
                    fallbackAllowed: savedAudioSettings.elevenLabsFallback,
                    elevenLabsEnabled: savedAudioSettings.elevenLabsEnabled,
                    rate: channelVoice ? `${channelVoice.speed >= 0 ? '+' : ''}${channelVoice.speed}%` : `${savedAudioSettings.speed >= 0 ? '+' : ''}${savedAudioSettings.speed}%`,
                    pitch: channelVoice ? `${channelVoice.pitch >= 0 ? '+' : ''}${channelVoice.pitch}Hz` : `${savedAudioSettings.pitch >= 0 ? '+' : ''}${savedAudioSettings.pitch}Hz`,
                };
                audioFiles = await runStage('audio-generation', 10 * 60_000, (signal) =>
                    generateVoiceovers(parsed.scenes, audioDir, voiceConfig, { signal }),
                );
            }
            audioStatus = audioFiles.size > 0 ? 'available' : 'unavailable';
        } catch (audioError) {
            audioFiles = new Map();
            audioStatus = 'failed';
            const audioMessage = audioError instanceof Error ? audioError.message : String(audioError);
            console.warn(`Narration unavailable; continuing with silent scenes: ${audioMessage}`);
            reportProgress('audio', 70, 'Narration unavailable; continuing without voice audio');
        }

        // Background Music & Auto-Ducking
        let resolvedMusicPath: string | undefined = undefined;
        if (!backgroundMusic && !isSafeDevelopmentMode()) {
            try {
                const freeMusic = await withDeadline(
                    () => resolveFreeBackgroundMusic({ query: title || parsed.videoStyle || 'ambient lofi' }),
                    pipelineDeadline,
                    'background music lookup',
                );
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
                        const silencePath = await withDeadline(
                            () => generateSilence(actualDuration, audioDir, scene.sceneNumber),
                            pipelineDeadline,
                            `silent audio for scene ${i + 1}`,
                        );
                        duckingVoicePaths.push(silencePath);
                    }
                }

                try {
                    const duckedBgmPath = await withDeadline(
                        () => applyAutoDucking(musicInputPath, duckingVoicePaths, audioDir),
                        pipelineDeadline,
                        'background music mixing',
                    );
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
                visualStatus: visualStates[index].status,
                visualAttempts: visualStates[index].attempts,
                visualError: visualStates[index].error,
                visualOrigin: visualStates[index].origin,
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
            audioStatus,
            assetNamespace: workspace.publicNamespace,
        };

        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        const dataPath = writeSceneDataFile(outputDir, sceneData);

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

        if (!isSafeDevelopmentMode()) {
            try {
                const { generateMetadataAI } = await import('./services/ai.service.js');
                const aiMeta = await withDeadline(
                    () => generateMetadataAI(title || 'Video', parsed.scenes),
                    pipelineDeadline,
                    'metadata generation',
                );
                if (aiMeta.description) description = aiMeta.description;
                if (aiMeta.hashtags) hashtags = aiMeta.hashtags;
            } catch {
                // AI unavailable — fall back to the mechanical defaults above
            }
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
            audioStatus,
            metadata: {
                scenes: parsed.scenes.length,
                duration: parsed.totalDuration,
                visualsFound,
            },
        };
    } catch (error: any) {
        const totalTime = Date.now() - totalStartTime;
        console.error(`Video generation failed after ${totalTime}ms: ${error.message}`);
        onProgress?.('error', 0, error.message);
        return {
            success: false,
            error: error.message,
            audioStatus,
        };
    }
}

export { deleteJobScene, reorderJobScenes, updateSceneInJob } from './infrastructure/pipeline/scene-editor';
