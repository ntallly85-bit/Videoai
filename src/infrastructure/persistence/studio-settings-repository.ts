import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';

export type Orientation = 'portrait' | 'landscape';
export type SettingsSection = 'production' | 'identity' | 'audio' | 'media' | 'assistant' | 'services' | 'preview';

export type TextConfig = {
    animation: 'fade' | 'slide' | 'zoom' | 'typewriter' | 'pop';
    position: 'top' | 'center' | 'bottom';
    color: string;
    fontSize: number;
    background: 'none' | 'box' | 'glass';
    glow: boolean;
};

export type ProductionSettings = {
    templateId: string | null;
    orientation: Orientation;
    resolution: '720p' | '1080p' | '1440p' | '4k';
    quality: 'draft' | 'standard' | 'high';
    sceneTransition: 'none' | 'fade' | 'slide' | 'zoom';
    sceneDurationSec: number;
    defaultVideo: string;
    showText: boolean;
    textConfig: TextConfig;
};

export type IdentitySettings = {
    characterId: string | null;
    characterName: string;
    appearance: { style: string; palette: string; outfit: string };
    motion: { intensity: number; camera: 'static' | 'slow-pan' | 'dynamic' };
    characterVoice: string;
    channelId: string | null;
    brandName: string;
    primaryColor: string;
    secondaryColor: string;
    watermark: { enabled: boolean; text: string; position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; opacity: number };
};

export type SavedVoice = {
    id: string;
    name: string;
    provider: string;
    voice: string;
    language: string;
    speed: number;
    pitch: number;
    model?: string;
    channelId?: string | null;
};

export type AudioSettings = {
    narratorMode: 'ai' | 'personal';
    provider: 'edge-tts' | 'elevenlabs' | 'voicebox' | 'openai-local' | 'xtts';
    language: string;
    voice: string;
    model: string;
    elevenLabsFallback: boolean;
    /** When true, ElevenLabs becomes the default TTS engine automatically once configured. */
    elevenLabsEnabled: boolean;
    speed: number;
    pitch: number;
    personalAudio: string;
    backgroundMusic: string;
    musicVolume: number;
    sfxEnabled: boolean;
    sfxVolume: number;
    savedVoices: SavedVoice[];
};

export type MediaSettings = {
    defaultVideo: string;
    reuseAssets: boolean;
    verifyAssets: boolean;
    autoFetch: boolean;
    allowedExtensions: string[];
    /** Local library files a project pins for reuse; an empty list means "any". */
    boundAssets: string[];
    /** Independently chosen image-generation provider (separate from the LLM default). */
    imageProviderId: string | null;
};

export type AssistantSettings = {
    enabled: boolean;
    providerId: string | null;
    model: string;
    autonomy: 'suggest' | 'auto';
    allowedTasks: string[];
    planning: { sceneCount: number; hookFirst: boolean; analyzeScript: boolean; describeScenes: boolean };
};

export type ServicesSettings = {
    productionService: 'local' | 'remotion' | 'agentic';
    mediaProviders: { openverse: boolean; pexels: boolean; pixabay: boolean };
    audioProvider: string;
    integrations: { youtube: boolean; tiktok: boolean; instagram: boolean; facebook: boolean };
};

export type PreviewSettings = {
    beforeExport: boolean;
    autoOpen: boolean;
    showConfidence: boolean;
    generateThumbnail: boolean;
};

export type StudioSettings = {
    production: ProductionSettings;
    identity: IdentitySettings;
    audio: AudioSettings;
    media: MediaSettings;
    assistant: AssistantSettings;
    services: ServicesSettings;
    preview: PreviewSettings;
    meta: {
        lastProviderId: string | null;
        lastProviderName: string | null;
        lastModel: string | null;
        lastPresetId: string | null;
        lastProjectId: string | null;
        updatedAt: string;
    };
    updatedAt: string;
};

export const DEFAULT_TEXT_CONFIG: TextConfig = {
    animation: 'fade',
    position: 'bottom',
    color: '#ffffff',
    fontSize: 52,
    background: 'glass',
    glow: false,
};

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
    production: {
        templateId: null,
        orientation: 'portrait',
        resolution: '1080p',
        quality: 'high',
        sceneTransition: 'fade',
        sceneDurationSec: 5,
        defaultVideo: 'default.mp4',
        showText: true,
        textConfig: { ...DEFAULT_TEXT_CONFIG },
    },
    identity: {
        characterId: null,
        characterName: '',
        appearance: { style: 'realistic', palette: 'warm', outfit: 'casual' },
        motion: { intensity: 50, camera: 'slow-pan' },
        characterVoice: '',
        channelId: null,
        brandName: '',
        primaryColor: '#4F46E5',
        secondaryColor: '#F59E0B',
        watermark: { enabled: false, text: '', position: 'bottom-right', opacity: 60 },
    },
    audio: {
        narratorMode: 'ai',
        provider: 'edge-tts',
        language: 'arabic',
        voice: '',
        model: 'eleven_multilingual_v2',
        elevenLabsFallback: true,
        elevenLabsEnabled: true,
        speed: 0,
        pitch: 0,
        personalAudio: '',
        backgroundMusic: '',
        musicVolume: 0.25,
        sfxEnabled: true,
        sfxVolume: 0.4,
        savedVoices: [],
    },
    media: {
        defaultVideo: 'default.mp4',
        reuseAssets: true,
        verifyAssets: true,
        autoFetch: true,
        allowedExtensions: ['mp4', 'mov', 'webm', 'jpg', 'jpeg', 'png', 'webp', 'mp3', 'wav', 'm4a'],
        boundAssets: [],
        imageProviderId: null,
    },
    assistant: {
        enabled: true,
        providerId: null,
        model: '',
        autonomy: 'suggest',
        allowedTasks: ['script', 'scene-plan', 'scene-description', 'metadata', 'critique'],
        planning: { sceneCount: 5, hookFirst: true, analyzeScript: true, describeScenes: true },
    },
    services: {
        productionService: 'agentic',
        mediaProviders: { openverse: true, pexels: false, pixabay: false },
        audioProvider: 'edge-tts',
        integrations: { youtube: false, tiktok: false, instagram: false, facebook: false },
    },
    preview: { beforeExport: true, autoOpen: true, showConfidence: true, generateThumbnail: true },
    meta: {
        lastProviderId: null,
        lastProviderName: null,
        lastModel: null,
        lastPresetId: null,
        lastProjectId: null,
        updatedAt: new Date(0).toISOString(),
    },
    updatedAt: new Date(0).toISOString(),
};

type AnyRecord = Record<string, any>;

function obj(value: unknown): AnyRecord {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as AnyRecord) : {};
}

function bool(value: unknown, fallback: boolean): boolean {
    return typeof value === 'boolean' ? value : fallback;
}

function num(value: unknown, min: number, max: number, fallback: number): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

function str(value: unknown, fallback: string, max = 300): string {
    return typeof value === 'string' ? value.slice(0, max) : fallback;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
    return allowed.includes(value as T) ? (value as T) : fallback;
}

function nullableId(value: unknown, fallback: string | null): string | null {
    if (value === null) return null;
    return typeof value === 'string' && value.trim() ? value.trim().slice(0, 160) : fallback;
}

function color(value: unknown, fallback: string): string {
    return typeof value === 'string' && /^#(?:[0-9a-fA-F]{3}){1,2}$/.test(value.trim()) ? value.trim() : fallback;
}

export function normalizeStudioSettings(raw: unknown): StudioSettings {
    const value = obj(raw);
    const production = obj(value.production);
    const textConfig = obj(production.textConfig);
    const identity = obj(value.identity);
    const appearance = obj(identity.appearance);
    const motion = obj(identity.motion);
    const watermark = obj(identity.watermark);
    const audio = obj(value.audio);
    const media = obj(value.media);
    const assistant = obj(value.assistant);
    const planning = obj(assistant.planning);
    const services = obj(value.services);
    const mediaProviders = obj(services.mediaProviders);
    const integrations = obj(services.integrations);
    const preview = obj(value.preview);
    const meta = obj(value.meta);

    const savedVoices: SavedVoice[] = Array.isArray(audio.savedVoices)
        ? audio.savedVoices
              .map((entry: unknown, index: number) => {
                  const voice = obj(entry);
                  const name = str(voice.name, '', 80);
                  if (!name) return undefined;
                  return {
                      id: str(voice.id, `voice_${index}`, 80),
                      name,
                      provider: str(voice.provider, 'edge-tts', 40),
                      voice: str(voice.voice, '', 120),
                      language: str(voice.language, 'arabic', 40),
                      speed: num(voice.speed, -100, 100, 0),
                      pitch: num(voice.pitch, -50, 50, 0),
                      model: str(voice.model, 'eleven_multilingual_v2', 100),
                      channelId: nullableId(voice.channelId, null),
                  } as SavedVoice;
              })
              .filter((entry: SavedVoice | undefined): entry is SavedVoice => Boolean(entry))
        : [];

    return {
        production: {
            templateId: nullableId(production.templateId, DEFAULT_STUDIO_SETTINGS.production.templateId),
            orientation: oneOf(production.orientation, ['portrait', 'landscape'] as const, 'portrait'),
            resolution: oneOf(production.resolution, ['720p', '1080p', '1440p', '4k'] as const, '1080p'),
            quality: oneOf(production.quality, ['draft', 'standard', 'high'] as const, 'high'),
            sceneTransition: oneOf(production.sceneTransition, ['none', 'fade', 'slide', 'zoom'] as const, 'fade'),
            sceneDurationSec: num(production.sceneDurationSec, 1, 60, 5),
            defaultVideo: str(production.defaultVideo, 'default.mp4', 200),
            showText: bool(production.showText, true),
            textConfig: {
                animation: oneOf(textConfig.animation, ['fade', 'slide', 'zoom', 'typewriter', 'pop'] as const, 'fade'),
                position: oneOf(textConfig.position, ['top', 'center', 'bottom'] as const, 'bottom'),
                color: color(textConfig.color, '#ffffff'),
                fontSize: num(textConfig.fontSize, 16, 144, 52),
                background: oneOf(textConfig.background, ['none', 'box', 'glass'] as const, 'glass'),
                glow: bool(textConfig.glow, false),
            },
        },
        identity: {
            characterId: nullableId(identity.characterId, null),
            characterName: str(identity.characterName, '', 120),
            appearance: {
                style: oneOf(appearance.style, ['realistic', 'cartoon', 'anime', '3d'] as const, 'realistic'),
                palette: oneOf(appearance.palette, ['warm', 'cool', 'neutral', 'vivid'] as const, 'warm'),
                outfit: str(appearance.outfit, 'casual', 80),
            },
            motion: {
                intensity: num(motion.intensity, 0, 100, 50),
                camera: oneOf(motion.camera, ['static', 'slow-pan', 'dynamic'] as const, 'slow-pan'),
            },
            characterVoice: str(identity.characterVoice, '', 120),
            channelId: nullableId(identity.channelId, null),
            brandName: str(identity.brandName, '', 120),
            primaryColor: color(identity.primaryColor, '#4F46E5'),
            secondaryColor: color(identity.secondaryColor, '#F59E0B'),
            watermark: {
                enabled: bool(watermark.enabled, false),
                text: str(watermark.text, '', 80),
                position: oneOf(
                    watermark.position,
                    ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const,
                    'bottom-right',
                ),
                opacity: num(watermark.opacity, 0, 100, 60),
            },
        },
        audio: {
            narratorMode: oneOf(audio.narratorMode, ['ai', 'personal'] as const, 'ai'),
            provider: oneOf(
                audio.provider,
                ['edge-tts', 'elevenlabs', 'voicebox', 'openai-local', 'xtts'] as const,
                'edge-tts',
            ),
            language: str(audio.language, 'arabic', 40),
            voice: str(audio.voice, '', 120),
            model: str(audio.model, 'eleven_multilingual_v2', 100),
            elevenLabsFallback: bool(audio.elevenLabsFallback, true),
            elevenLabsEnabled: bool(audio.elevenLabsEnabled, true),
            speed: num(audio.speed, -100, 100, 0),
            pitch: num(audio.pitch, -50, 50, 0),
            personalAudio: str(audio.personalAudio, '', 200),
            backgroundMusic: str(audio.backgroundMusic, '', 200),
            musicVolume: num(audio.musicVolume, 0, 1, 0.25),
            sfxEnabled: bool(audio.sfxEnabled, true),
            sfxVolume: num(audio.sfxVolume, 0, 1, 0.4),
            savedVoices,
        },
        media: {
            defaultVideo: str(media.defaultVideo, 'default.mp4', 200),
            reuseAssets: bool(media.reuseAssets, true),
            verifyAssets: bool(media.verifyAssets, true),
            autoFetch: bool(media.autoFetch, true),
            allowedExtensions: Array.isArray(media.allowedExtensions)
                ? media.allowedExtensions.map((item: unknown) => String(item).replace(/^\./, '').toLowerCase()).filter(Boolean).slice(0, 30)
                : [...DEFAULT_STUDIO_SETTINGS.media.allowedExtensions],
            boundAssets: Array.isArray(media.boundAssets)
                ? media.boundAssets.map((item: unknown) => String(item).trim()).filter(Boolean).slice(0, 200)
                : [],
            imageProviderId: nullableId(media.imageProviderId, null),
        },
        assistant: {
            enabled: bool(assistant.enabled, true),
            providerId: nullableId(assistant.providerId, null),
            model: str(assistant.model, '', 200),
            autonomy: oneOf(assistant.autonomy, ['suggest', 'auto'] as const, 'suggest'),
            allowedTasks: Array.isArray(assistant.allowedTasks)
                ? assistant.allowedTasks.map((item: unknown) => String(item)).filter(Boolean).slice(0, 20)
                : [...DEFAULT_STUDIO_SETTINGS.assistant.allowedTasks],
            planning: {
                sceneCount: num(planning.sceneCount, 1, 30, 5),
                hookFirst: bool(planning.hookFirst, true),
                analyzeScript: bool(planning.analyzeScript, true),
                describeScenes: bool(planning.describeScenes, true),
            },
        },
        services: {
            productionService: oneOf(services.productionService, ['local', 'remotion', 'agentic'] as const, 'agentic'),
            mediaProviders: {
                openverse: bool(mediaProviders.openverse, true),
                pexels: bool(mediaProviders.pexels, false),
                pixabay: bool(mediaProviders.pixabay, false),
            },
            audioProvider: str(services.audioProvider, 'edge-tts', 40),
            integrations: {
                youtube: bool(integrations.youtube, false),
                tiktok: bool(integrations.tiktok, false),
                instagram: bool(integrations.instagram, false),
                facebook: bool(integrations.facebook, false),
            },
        },
        preview: {
            beforeExport: bool(preview.beforeExport, true),
            autoOpen: bool(preview.autoOpen, true),
            showConfidence: bool(preview.showConfidence, true),
            generateThumbnail: bool(preview.generateThumbnail, true),
        },
        meta: {
            lastProviderId: nullableId(meta.lastProviderId, null),
            lastProviderName: typeof meta.lastProviderName === 'string' ? meta.lastProviderName.slice(0, 120) : null,
            lastModel: typeof meta.lastModel === 'string' ? meta.lastModel.slice(0, 200) : null,
            lastPresetId: nullableId(meta.lastPresetId, null),
            lastProjectId: nullableId(meta.lastProjectId, null),
            updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : new Date(0).toISOString(),
        },
        updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date(0).toISOString(),
    };
}

function deepMerge(base: AnyRecord, patch: AnyRecord): AnyRecord {
    const result: AnyRecord = { ...base };
    for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        if (value && typeof value === 'object' && !Array.isArray(value) && typeof base[key] === 'object' && !Array.isArray(base[key])) {
            result[key] = deepMerge(obj(base[key]), value as AnyRecord);
        } else {
            result[key] = value;
        }
    }
    return result;
}

/** Deep-merge a partial settings patch into a full settings object. Arrays are replaced, not concatenated. */
export function mergeSettings(base: StudioSettings, patch: Partial<StudioSettings> | AnyRecord): StudioSettings {
    return normalizeStudioSettings(deepMerge(base as unknown as AnyRecord, obj(patch)));
}

export class StudioSettingsRepository {
    constructor(private readonly file: string = resolveWorkspacePath('catalog', 'studio-settings.json')) {}

    get(): StudioSettings {
        if (!fs.existsSync(this.file)) return normalizeStudioSettings({});
        try {
            return normalizeStudioSettings(JSON.parse(fs.readFileSync(this.file, 'utf8')));
        } catch {
            return normalizeStudioSettings({});
        }
    }

    private write(settings: StudioSettings): void {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
    }

    replace(settings: StudioSettings): StudioSettings {
        const next = { ...normalizeStudioSettings(settings), updatedAt: new Date().toISOString() };
        this.write(next);
        return next;
    }

    patch(patch: Partial<StudioSettings> | AnyRecord): StudioSettings {
        return this.replace(mergeSettings(this.get(), patch));
    }

    setLastUsed(info: { providerId: string; providerName: string; model: string }): void {
        const current = this.get();
        this.write({
            ...current,
            meta: {
                ...current.meta,
                lastProviderId: info.providerId,
                lastProviderName: info.providerName,
                lastModel: info.model,
                updatedAt: new Date().toISOString(),
            },
        });
    }
}

export const studioSettingsRepository = new StudioSettingsRepository();
