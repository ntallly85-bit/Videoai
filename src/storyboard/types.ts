import { z } from 'zod';

/**
 * Storyboard (photo → video) contracts.
 *
 * This module is deliberately independent from the AI generation pipeline:
 * it stores a photo storyboard, compiles it to the shared `scene-data.json`
 * contract, and lets the renderer turn it into an MP4. Nothing here is used
 * unless a job explicitly carries `mode: 'storyboard'`.
 */

export const STORYBOARD_ASPECTS = ['9:16', '16:9', '1:1'] as const;
export const STORYBOARD_QUALITIES = ['fast', 'balanced', 'high'] as const;
export const STORYBOARD_MOTIONS = ['none', 'zoomIn', 'zoomOut', 'panLeft', 'panRight', 'auto'] as const;
export const STORYBOARD_TRANSITIONS = [
    'cut',
    'fade',
    'slideleft',
    'slideright',
    'wipeleft',
    'wiperight',
    'zoomin',
    'circleopen',
] as const;
export const STORYBOARD_GRADES = ['none', 'warm', 'cool', 'cinematic', 'vivid'] as const;
export const STORYBOARD_FITS = ['cover', 'contain', 'blur'] as const;
export const STORYBOARD_TEXT_POSITIONS = ['bottom', 'center', 'top'] as const;
export const STORYBOARD_AUDIO_MODES = ['none', 'tts', 'file'] as const;
export const STORYBOARD_VOICE_PROVIDERS = ['auto', 'local', 'elevenlabs'] as const;

export const STORYBOARD_LIMITS = {
    maxImagesPerProject: 60,
    maxImageBytes: 25 * 1024 * 1024,
    maxImageEdge: 2560,
    maxSourcePixels: 80 * 1000 * 1000,
    maxAudioBytes: 40 * 1024 * 1024,
    maxAudioSeconds: 300,
    minSceneSeconds: 1,
    maxSceneSeconds: 15,
    maxTextChars: 240,
    maxNarrationChars: 1200,
    maxTotalSeconds: 600,
    maxTransitionSeconds: 2,
} as const;

const transitionSchema = z
    .object({
        type: z.enum(STORYBOARD_TRANSITIONS),
        durationSec: z.number().min(0).max(STORYBOARD_LIMITS.maxTransitionSeconds),
    })
    .strict();

const textSchema = z
    .object({
        content: z.string().max(STORYBOARD_LIMITS.maxTextChars),
        position: z.enum(STORYBOARD_TEXT_POSITIONS).default('bottom'),
    })
    .strict();

const audioSchema = z
    .object({
        mode: z.enum(STORYBOARD_AUDIO_MODES),
        text: z.string().max(STORYBOARD_LIMITS.maxNarrationChars).optional(),
        provider: z.enum(STORYBOARD_VOICE_PROVIDERS).optional(),
        voice: z.string().max(160).optional(),
        /** Reference to an uploaded narration asset (audio mode 'file'). */
        fileAssetId: z.string().max(80).optional(),
    })
    .strict();

export const storyboardItemSchema = z
    .object({
        id: z.string().regex(/^it_[a-z0-9]{6,40}$/),
        assetId: z.string().min(1).max(80),
        durationSec: z.number().min(STORYBOARD_LIMITS.minSceneSeconds).max(STORYBOARD_LIMITS.maxSceneSeconds),
        motion: z.enum(STORYBOARD_MOTIONS).default('auto'),
        transition: transitionSchema.optional(),
        text: textSchema.optional(),
        grade: z.enum(STORYBOARD_GRADES).default('none'),
        audio: audioSchema.optional(),
    })
    .strict();

const cardSchema = z
    .object({
        title: z.string().max(120),
        subtitle: z.string().max(160).optional(),
        durationSec: z.number().min(1).max(10).optional(),
    })
    .strict();

export const storyboardSettingsSchema = z
    .object({
        aspect: z.enum(STORYBOARD_ASPECTS).default('9:16'),
        quality: z.enum(STORYBOARD_QUALITIES).default('balanced'),
        fps: z.number().int().min(20).max(30).default(25),
        defaultDurationSec: z
            .number()
            .min(STORYBOARD_LIMITS.minSceneSeconds)
            .max(STORYBOARD_LIMITS.maxSceneSeconds)
            .default(3),
        transitionDefault: transitionSchema.default({ type: 'fade', durationSec: 0.5 }),
        motionDefault: z.enum(STORYBOARD_MOTIONS).default('auto'),
        fit: z.enum(STORYBOARD_FITS).default('cover'),
        captions: z
            .object({
                enabled: z.boolean().default(true),
                fontSize: z.number().int().min(18).max(120).default(44),
            })
            .strict()
            .default({ enabled: true, fontSize: 44 }),
        music: z
            .object({
                source: z.enum(['none', 'auto', 'file']).default('none'),
                file: z.string().max(255).optional(),
                volume: z.number().min(0).max(1).default(0.22),
                duck: z.boolean().default(true),
            })
            .strict()
            .default({ source: 'none', volume: 0.22, duck: true }),
        voice: z
            .object({
                provider: z.enum(STORYBOARD_VOICE_PROVIDERS).default('auto'),
                elevenLabsVoiceId: z.string().max(120).optional(),
                rate: z.number().min(0.5).max(2).default(1),
            })
            .strict()
            .default({ provider: 'auto', rate: 1 }),
        intro: cardSchema.optional(),
        outro: cardSchema.optional(),
    })
    .strict();

export const storyboardProjectSchema = z
    .object({
        version: z.literal(1).default(1),
        id: z.string().regex(/^sb_[a-z0-9]{8,40}$/),
        title: z.string().min(1).max(120),
        createdAt: z.string(),
        updatedAt: z.string(),
        settings: storyboardSettingsSchema,
        items: z.array(storyboardItemSchema).max(STORYBOARD_LIMITS.maxImagesPerProject),
    })
    .strict();

export const storyboardProjectUpdateSchema = z
    .object({
        title: z.string().min(1).max(120).optional(),
        settings: storyboardSettingsSchema.optional(),
        items: z.array(storyboardItemSchema).max(STORYBOARD_LIMITS.maxImagesPerProject).optional(),
    })
    .strict();

export type StoryboardAspect = (typeof STORYBOARD_ASPECTS)[number];
export type StoryboardQuality = (typeof STORYBOARD_QUALITIES)[number];
export type StoryboardMotion = (typeof STORYBOARD_MOTIONS)[number];
export type StoryboardTransition = (typeof STORYBOARD_TRANSITIONS)[number];
export type StoryboardGrade = (typeof STORYBOARD_GRADES)[number];
export type StoryboardFit = (typeof STORYBOARD_FITS)[number];
export type StoryboardItem = z.infer<typeof storyboardItemSchema>;
export type StoryboardSettings = z.infer<typeof storyboardSettingsSchema>;
export type StoryboardProject = z.infer<typeof storyboardProjectSchema>;
export type StoryboardProjectUpdate = z.infer<typeof storyboardProjectUpdateSchema>;

export type StoryboardAssetKind = 'image' | 'audio';

export interface StoryboardAsset {
    id: string;
    kind: StoryboardAssetKind;
    /** Stored filename (already sanitised, unique inside the project). */
    filename: string;
    originalName: string;
    mime: string;
    sizeBytes: number;
    sha256: string;
    width?: number;
    height?: number;
    durationSec?: number;
    createdAt: string;
    hasAlpha?: boolean;
}

export interface StoryboardAssetIndex {
    version: 1;
    assets: StoryboardAsset[];
}

/** Output geometry for an aspect/quality pair. */
export interface StoryboardDimensions {
    width: number;
    height: number;
    fps: number;
    quality: StoryboardQuality;
}

export function dimensionsFor(aspect: StoryboardAspect, quality: StoryboardQuality, fps = 25): StoryboardDimensions {
    const shortEdge = quality === 'fast' ? 720 : 1080;
    const longEdge = quality === 'fast' ? 1280 : 1920;
    if (aspect === '16:9') {
        return { width: longEdge, height: shortEdge, fps, quality };
    }
    if (aspect === '1:1') {
        return { width: shortEdge, height: shortEdge, fps, quality };
    }
    return { width: shortEdge, height: longEdge, fps, quality };
}

export function isStoryboardAspect(value: string): value is StoryboardAspect {
    return (STORYBOARD_ASPECTS as readonly string[]).includes(value);
}
