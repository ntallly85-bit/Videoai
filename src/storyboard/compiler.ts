import { BadRequestError } from '../lib/errors';
import type {
    StoryboardAsset,
    StoryboardItem,
    StoryboardMotion,
    StoryboardProject,
    StoryboardTransition,
} from './types';
import { dimensionsFor } from './types';

export const INTRO_CARD_DEFAULT_SEC = 2.5;
export const OUTRO_CARD_DEFAULT_SEC = 3;

export interface TimelineEntry {
    index: number;
    startSec: number;
    durationSec: number;
    /** Transition that joins this scene to the previous one (absent for the first). */
    transitionIn?: { type: StoryboardTransition; durationSec: number };
}

export interface CompiledTimeline {
    entries: TimelineEntry[];
    totalDurationSec: number;
}

function clampTransition(requested: number, previousDuration: number, currentDuration: number): number {
    const hardLimit = 0.5 * Math.min(previousDuration, currentDuration);
    return Math.max(0, Math.min(requested, hardLimit));
}

/**
 * Lay scenes on one timeline. A crossfade overlaps two scenes, so the total
 * duration is `sum(durations) - sum(crossfades)` and each scene starts
 * `duration - transition` after the previous one. This mirrors how the FFmpeg
 * `xfade` chain offsets are computed, keeping video and audio in sync.
 */
export function computeTimeline(
    durations: number[],
    transitions: Array<{ type: StoryboardTransition; durationSec: number } | undefined>,
): CompiledTimeline {
    const entries: TimelineEntry[] = [];
    let cursor = 0;
    durations.forEach((duration, index) => {
        const raw = transitions[index];
        const transitionIn =
            index === 0 || !raw || raw.type === 'cut'
                ? undefined
                : {
                      type: raw.type,
                      durationSec: clampTransition(raw.durationSec, durations[index - 1], duration),
                  };
        if (transitionIn) cursor -= transitionIn.durationSec;
        entries.push({ index, startSec: Math.max(0, cursor), durationSec: duration, transitionIn });
        cursor += duration;
    });
    return { entries, totalDurationSec: Math.max(0, cursor) };
}

export function resolveMotion(item: StoryboardItem, project: StoryboardProject): StoryboardMotion {
    if (item.motion !== 'auto') return item.motion;
    if (project.settings.motionDefault !== 'auto') return project.settings.motionDefault;
    // Deterministic alternation: reproducible renders, no random() jitter.
    return item.id.charCodeAt(3) % 2 === 0 ? 'zoomIn' : 'zoomOut';
}

export function cardDuration(seconds: number | undefined, fallback: number): number {
    return typeof seconds === 'number' && seconds > 0 ? seconds : fallback;
}

export interface CompiledScene {
    sceneNumber: number;
    duration: number;
    visualDescription: string;
    voiceoverText: string;
    searchKeywords: string[];
    visual: {
        type: 'image';
        url: string;
        localPath: string;
        width?: number;
        height?: number;
        sourceAssetId: string;
    };
    /** Existing narration audio on disk (uploaded file). TTS is prepared at render time. */
    audioPath?: string;
    narration?: { text: string; provider: 'auto' | 'local' | 'elevenlabs'; voice?: string; rate: number };
    transition: string;
    transitionDurationSec: number;
    kenBurns: StoryboardMotion;
    grade: string;
    text?: { content: string; position: 'bottom' | 'center' | 'top' };
    filter: 'none';
    storyboardAssetId: string;
}

export interface CompiledSceneData {
    scenes: CompiledScene[];
    totalDuration: number;
    orientation: 'portrait' | 'landscape' | 'square';
    style: string;
    title: string;
    showText: boolean;
    textConfig: { enabled: boolean; position: string; fontSize: number };
    backgroundMusic: string | null;
    musicVolume: number;
    audioStatus: 'pending' | 'available' | 'unavailable';
    assetNamespace: string;
    renderMode: 'storyboard';
    storyboard: {
        projectId: string;
        aspect: string;
        width: number;
        height: number;
        fps: number;
        quality: string;
        fit: string;
        transitionSec: number;
        captionsEnabled: boolean;
        captionFontSize: number;
        music: { source: 'none' | 'auto' | 'file'; file?: string; volume: number; duck: boolean };
        intro?: { title: string; subtitle?: string; durationSec: number };
        outro?: { title: string; subtitle?: string; durationSec: number };
        voice: { provider: 'auto' | 'local' | 'elevenlabs'; elevenLabsVoiceId?: string; rate: number };
    };
}

function orientationFor(aspect: string): 'portrait' | 'landscape' | 'square' {
    if (aspect === '16:9') return 'landscape';
    if (aspect === '1:1') return 'square';
    return 'portrait';
}

export function compileStoryboard(project: StoryboardProject, assets: StoryboardAsset[]): CompiledSceneData {
    if (project.items.length === 0) {
        throw new BadRequestError('أضف صورة واحدة على الأقل قبل إنشاء الفيديو.');
    }

    const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
    const scenes: CompiledScene[] = [];

    for (const item of project.items) {
        const asset = assetsById.get(item.assetId);
        if (!asset || asset.kind !== 'image') {
            throw new BadRequestError(`صورة المشهد ${item.id} غير موجودة أو لم تعد متاحة.`);
        }

        let duration = item.durationSec;
        let audioPath: string | undefined;
        let narration: CompiledScene['narration'];

        const audio = item.audio;
        if (audio && audio.mode === 'file') {
            const audioAsset = audio.fileAssetId ? assetsById.get(audio.fileAssetId) : undefined;
            if (!audioAsset || audioAsset.kind !== 'audio') {
                throw new BadRequestError('ملف التعليق الصوتي المرفق غير موجود.');
            }
            audioPath = audioFilePlaceholder(audioAsset);
            // Never cut a narration mid-sentence: the scene grows to fit it.
            duration = Math.max(duration, (audioAsset.durationSec ?? 0) + 0.25);
        } else if (audio && audio.mode === 'tts') {
            const text = (audio.text ?? '').trim();
            if (!text) {
                throw new BadRequestError('اكتب نص التعليق الصوتي أو اختر "بدون تعليق".');
            }
            narration = {
                text,
                provider: audio.provider ?? project.settings.voice.provider,
                voice: audio.voice ?? project.settings.voice.elevenLabsVoiceId,
                rate: project.settings.voice.rate,
            };
        }

        scenes.push({
            sceneNumber: scenes.length + 1,
            duration,
            visualDescription: item.text?.content ?? '',
            voiceoverText: narration?.text ?? '',
            searchKeywords: [],
            visual: {
                type: 'image',
                url: 'local',
                localPath: asset.filename,
                width: asset.width,
                height: asset.height,
                sourceAssetId: asset.id,
            },
            audioPath,
            narration,
            transition: item.transition?.type ?? project.settings.transitionDefault.type,
            transitionDurationSec: item.transition?.durationSec ?? project.settings.transitionDefault.durationSec,
            kenBurns: resolveMotion(item, project),
            grade: item.grade,
            text: item.text ? { content: item.text.content, position: item.text.position } : undefined,
            filter: 'none',
            storyboardAssetId: asset.id,
        });
    }

    const timeline = computeTimeline(
        scenes.map((scene) => scene.duration),
        scenes.map((scene) => ({ type: scene.transition as StoryboardTransition, durationSec: scene.transitionDurationSec })),
    );

    const intro = project.settings.intro
        ? {
              title: project.settings.intro.title,
              subtitle: project.settings.intro.subtitle,
              durationSec: cardDuration(project.settings.intro.durationSec, INTRO_CARD_DEFAULT_SEC),
          }
        : undefined;
    const outro = project.settings.outro
        ? {
              title: project.settings.outro.title,
              subtitle: project.settings.outro.subtitle,
              durationSec: cardDuration(project.settings.outro.durationSec, OUTRO_CARD_DEFAULT_SEC),
          }
        : undefined;
    const totalDuration = timeline.totalDurationSec + (intro?.durationSec ?? 0) + (outro?.durationSec ?? 0);

    return {
        scenes,
        totalDuration: Number(totalDuration.toFixed(3)),
        orientation: orientationFor(project.settings.aspect),
        style: 'storyboard',
        title: project.title,
        showText: project.settings.captions.enabled,
        textConfig: {
            enabled: project.settings.captions.enabled,
            position: 'bottom',
            fontSize: project.settings.captions.fontSize,
        },
        backgroundMusic: project.settings.music.source === 'none' ? null : (project.settings.music.file ?? 'auto'),
        musicVolume: project.settings.music.volume,
        audioStatus: scenes.some((scene) => scene.audioPath || scene.narration) ? 'pending' : 'unavailable',
        assetNamespace: project.id,
        renderMode: 'storyboard',
        storyboard: {
            projectId: project.id,
            aspect: project.settings.aspect,
            width: dimensionsFor(project.settings.aspect, project.settings.quality, project.settings.fps).width,
            height: dimensionsFor(project.settings.aspect, project.settings.quality, project.settings.fps).height,
            fps: project.settings.fps,
            quality: project.settings.quality,
            fit: project.settings.fit,
            transitionSec: project.settings.transitionDefault.durationSec,
            captionsEnabled: project.settings.captions.enabled,
            captionFontSize: project.settings.captions.fontSize,
            music: {
                source: project.settings.music.source,
                file: project.settings.music.file,
                volume: project.settings.music.volume,
                duck: project.settings.music.duck,
            },
            intro,
            outro,
            voice: {
                provider: project.settings.voice.provider,
                elevenLabsVoiceId: project.settings.voice.elevenLabsVoiceId,
                rate: project.settings.voice.rate,
            },
        },
    };
}

/**
 * Narration files are resolved to absolute paths by the renderer (it owns the
 * project directory). The compiler only needs a stable, deterministic token.
 */
function audioFilePlaceholder(asset: StoryboardAsset): string {
    return `asset:${asset.id}`;
}

export interface EstimateSummary {
    durationSec: number;
    images: number;
    hasNarration: boolean;
    width: number;
    height: number;
    fps: number;
    estimatedOutputMB: number;
    estimatedRenderSeconds: number;
}

/** Rough, honest estimate used by the UI (real time is measured at render). */
export function estimateStoryboard(project: StoryboardProject, assets: StoryboardAsset[]): EstimateSummary {
    const compiled = compileStoryboard(project, assets);
    const bitrateMbps = project.settings.quality === 'fast' ? 3.2 : project.settings.quality === 'high' ? 8 : 5.5;
    const audioMbps = 0.16;
    const durationSec = compiled.totalDuration;
    const speed = project.settings.quality === 'fast' ? 0.7 : 1.2;
    return {
        durationSec,
        images: project.items.length,
        hasNarration: compiled.scenes.some((scene) => scene.audioPath || scene.narration),
        width: compiled.storyboard.width,
        height: compiled.storyboard.height,
        fps: compiled.storyboard.fps,
        estimatedOutputMB: Number((((bitrateMbps + audioMbps) * durationSec) / 8).toFixed(1)),
        estimatedRenderSeconds: Math.round(durationSec * speed),
    };
}
