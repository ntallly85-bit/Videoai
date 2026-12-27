import { z } from 'zod';
import { MAX_TITLE_LENGTH } from '../constants/config';
import { pipelineJobRequestSchema } from '../shared/contracts/job.contract';

const safeFilenameSchema = z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[^\\/]+$/, 'Invalid filename.')
    // SECURITY: reject path-traversal segments so a crafted value cannot escape
    // the intended directory when joined into a resolved project path.
    .refine((s) => !s.includes('..'), 'Filename must not contain "..".')
    .refine((s) => s !== '.', 'Filename must not be ".".');

const textConfigSchema = z
    .object({
        animation: z.enum(['fade', 'slide', 'zoom', 'typewriter', 'pop']).optional(),
        background: z.enum(['none', 'box', 'glass']).optional(),
        color: z
            .string()
            .trim()
            .regex(/^#(?:[0-9a-fA-F]{3}){1,2}$/, 'Invalid subtitle color.')
            .optional(),
        fontSize: z.number().int().min(16).max(144).optional(),
        glow: z.boolean().optional(),
        position: z.enum(['top', 'center', 'bottom']).optional(),
    })
    .strict();

const voiceConfigSchema = z
    .object({
        pitch: z.number().int().min(-50).max(50).optional(),
        rate: z.number().int().min(-100).max(100).optional(),
        voice: z.string().trim().min(1).max(120).optional(),
    })
    .strict();

export const startJobBodySchema = pipelineJobRequestSchema.omit({
    id: true,
    publicId: true,
});

export const updateEnvBodySchema = z
    .object({
        OPENVERSE_ENABLED: z.enum(['true', 'false']).optional(),
        PEXELS_API_KEY: z.string().trim().max(300).optional(),
        PIXABAY_API_KEY: z.string().trim().max(300).optional(),
        GEMINI_API_KEY: z.string().trim().max(300).optional(),
        PUBLIC_BASE_URL: z.string().trim().url().max(500).optional(),
    })
    .strict()
    .refine((value) => Object.values(value).some((entry) => typeof entry === 'string' && entry.length > 0), {
        message: 'At least one environment value must be provided.',
    });

export const elevenLabsCredentialSchema = z.object({
    apiKey: z.string().trim().min(1).max(300),
}).strict();

export const jobIdParamsSchema = z
    .object({
        jobId: z
            .string()
            .trim()
            .min(1)
            .max(128)
            .regex(/^job_[a-zA-Z0-9_-]+$/, 'Invalid job ID.'),
    })
    .strict();

export const listJobsQuerySchema = z
    .object({
        status: z.enum(['pending', 'processing', 'awaiting_review', 'cancelling', 'cancelled', 'completed', 'failed']).optional(),
        page: z.coerce.number().int().min(1).max(10000).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(20),
    })
    .strict();

export const listVideosQuerySchema = z
    .object({
        q: z.string().trim().max(100).optional(),
        status: z.enum(['pending', 'processing', 'awaiting_review', 'cancelling', 'cancelled', 'completed', 'failed']).optional(),
        sort: z.enum(['newest', 'oldest']).default('newest'),
        page: z.coerce.number().int().min(1).max(10000).optional(),
        pageSize: z.coerce.number().int().min(1).max(100).optional(),
    })
    .strict();

export const catalogIdParamsSchema = z
    .object({ id: z.string().trim().min(3).max(160).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid catalog ID.') })
    .strict();

const catalogName = z.string().trim().min(1).max(120);
const catalogDescription = z.string().trim().max(2000).optional();

export const projectBodySchema = z.object({ name: catalogName, description: catalogDescription, archived: z.boolean().default(false) }).strict();
export const projectUpdateBodySchema = projectBodySchema.partial().strict();
export const templateBodySchema = z.object({
    name: catalogName,
    description: catalogDescription,
    script: z.string().trim().min(1).max(20000),
    orientation: z.enum(['portrait', 'landscape']).default('portrait'),
    tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
}).strict();
export const templateUpdateBodySchema = templateBodySchema.partial().strict();
const characterAppearanceSchema = z
    .object({
        style: z.enum(['realistic', 'cartoon', 'anime', '3d']).optional(),
        palette: z.enum(['warm', 'cool', 'neutral', 'vivid']).optional(),
        outfit: z.string().trim().max(80).optional(),
    })
    .strict();
const characterMotionSchema = z
    .object({
        intensity: z.number().int().min(0).max(100).optional(),
        camera: z.enum(['static', 'slow-pan', 'dynamic']).optional(),
    })
    .strict();
const characterVoiceSettingsSchema = z
    .object({
        provider: z.string().trim().max(40).optional(),
        language: z.string().trim().max(40).optional(),
        speed: z.number().int().min(-100).max(100).optional(),
        pitch: z.number().int().min(-50).max(50).optional(),
    })
    .strict();
export const characterBodySchema = z.object({
    name: catalogName,
    description: catalogDescription,
    voice: z.string().trim().max(120).optional(),
    appearance: characterAppearanceSchema.optional(),
    motion: characterMotionSchema.optional(),
    voiceSettings: characterVoiceSettingsSchema.optional(),
}).strict();
export const characterUpdateBodySchema = characterBodySchema.partial().strict();
export const channelBodySchema = z.object({
    name: catalogName,
    platform: z.enum(['youtube', 'tiktok', 'instagram', 'facebook']),
    handle: z.string().trim().max(120).optional(),
    enabled: z.boolean().default(true),
    brand: z
        .object({
            primaryColor: z.string().trim().regex(/^#(?:[0-9a-fA-F]{3}){1,2}$/).optional(),
            secondaryColor: z.string().trim().regex(/^#(?:[0-9a-fA-F]{3}){1,2}$/).optional(),
            watermark: z.string().trim().max(80).optional(),
        })
        .strict()
        .optional(),
}).strict();
export const channelUpdateBodySchema = channelBodySchema.partial().strict();

export const videoIdParamsSchema = z
    .object({
        videoId: z
            .string()
            .trim()
            .min(1)
            .max(128)
            .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid video ID.'),
    })
    .strict();

export const sceneParamsSchema = z
    .object({
        jobId: z
            .string()
            .trim()
            .min(1)
            .max(128)
            .regex(/^job_[a-zA-Z0-9_-]+$/, 'Invalid job ID.'),
        sceneIndex: z.string().trim().regex(/^\d+$/, 'Invalid scene index.'),
    })
    .strict();

export const reorderScenesBodySchema = z
    .object({
        fromIndex: z.number().int().min(0),
        toIndex: z.number().int().min(0),
    })
    .strict();

export const updateSceneBodySchema = z
    .object({
        voiceoverText: z.string().trim().min(1).max(5000).optional(),
        searchKeywords: z.array(z.string().trim().min(1).max(60)).min(1).max(12).optional(),
        localAsset: safeFilenameSchema.optional(),
        duration: z.number().int().min(1).max(600).optional(),
        showText: z.boolean().optional(),
        voiceConfig: voiceConfigSchema.optional(),
    })
    .strict()
    .refine((value) => Object.keys(value).length > 0, {
        message: 'At least one scene field must be provided.',
    });

/** Base64 scene image attachment (bounded; the route raises the JSON limit). */
export const attachSceneAssetBodySchema = z
    .object({
        dataBase64: z.string().min(16).max(28_000_000),
        filename: safeFilenameSchema.optional(),
    })
    .strict();

export const refineSceneBodySchema = z
    .object({
        instruction: z.string().trim().min(1).max(500),
    })
    .strict();

export const generateScriptBodySchema = z
    .object({
        prompt: z.string().trim().min(1).max(2000),
    })
    .strict();

export const aiProviderKindSchema = z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/i, 'Invalid provider kind.');

const imageAdapterSpecSchema = z
    .object({
        request: z
            .object({
                method: z.enum(['POST', 'PUT', 'PATCH']).optional(),
                path: z.string().trim().min(1).max(300),
                headers: z.record(z.string().max(120), z.string().max(2000)).optional(),
                body: z.unknown().optional(),
                bodyType: z.enum(['json', 'form']).optional(),
            })
            .strict(),
        response: z
            .object({
                urlPath: z.string().trim().max(200).optional(),
                b64Path: z.string().trim().max(200).optional(),
            })
            .strict()
            .optional(),
        reference: z
            .object({
                mode: z.enum(['none', 'dataUri', 'base64']),
                field: z.string().trim().max(80).optional(),
            })
            .strict()
            .optional(),
    })
    .strict();

export const aiProviderBodySchema = z
    .object({
        name: z.string().trim().min(1).max(120),
        kind: aiProviderKindSchema,
        baseUrl: z.string().trim().max(500).regex(/^https?:\/\/[^\s]+$/i, 'Base URL must be an http(s) URL.'),
        model: z.string().trim().min(1).max(200),
        apiKey: z.string().max(4000).optional(),
        enabled: z.boolean().optional().default(true),
        isDefault: z.boolean().optional().default(false),
        imageAdapter: imageAdapterSpecSchema.optional(),
        priority: z.number().int().min(1).max(1000).optional(),
        autoModel: z.boolean().optional(),
        modelRotation: z.boolean().optional(),
        routingMode: z.enum(['inherit', 'round-robin', 'auto-routing']).optional(),
        maxAttempts: z.number().int().min(0).max(10).optional(),
        timeoutMs: z.number().int().min(100).max(300000).optional(),
        fallbackProviderIds: z.array(z.string().trim().min(3).max(160)).max(10).optional(),
        excludedModels: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
        models: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
    })
    .strict();

export const aiProviderUpdateSchema = aiProviderBodySchema.partial().strict();

export const providerCredentialBodySchema = z
    .object({
        apiKey: z.string().trim().min(1).max(4000),
        label: z.string().trim().max(60).optional(),
    })
    .strict();

export const providerCredentialParamsSchema = z
    .object({
        id: z.string().trim().min(3).max(160).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid provider ID.'),
        credentialId: z.string().trim().min(3).max(160).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid credential ID.'),
    })
    .strict();

const identityReferenceImages = z.array(z.string().trim().min(1).max(500)).max(8).optional();
const identitySeed = z.number().int().min(0).max(4294967295).optional();

export const visualIdentityBodySchema = z
    .object({
        name: catalogName,
        description: catalogDescription,
        character: z
            .object({
                name: z.string().trim().max(120).optional(),
                promptFragment: z.string().trim().max(600).optional(),
                negativePrompt: z.string().trim().max(400).optional(),
                referenceImages: identityReferenceImages,
                referenceStrategy: z.enum(['collage', 'first', 'all']).optional(),
                seed: identitySeed,
            })
            .strict()
            .optional(),
        brand: z
            .object({
                name: z.string().trim().max(120).optional(),
                logo: z.string().trim().max(500).optional(),
                colors: z.array(z.string().trim().regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i, 'Invalid hex color.')).max(8).optional(),
                tagline: z.string().trim().max(200).optional(),
                fontFamily: z.string().trim().max(120).optional(),
            })
            .strict()
            .optional(),
        style: z
            .object({
                promptFragment: z.string().trim().max(600).optional(),
                negativePrompt: z.string().trim().max(400).optional(),
                grade: z.string().trim().max(40).optional(),
                preset: z.string().trim().max(40).optional(),
                referenceImages: identityReferenceImages,
                seed: identitySeed,
            })
            .strict()
            .optional(),
    })
    .strict();

export const visualIdentityUpdateBodySchema = visualIdentityBodySchema.partial().strict();

export const aiProviderReorderSchema = z
    .object({ ids: z.array(z.string().trim().min(3).max(160)).min(1).max(100) })
    .strict();

export const aiProviderExcludeSchema = z
    .object({ minutes: z.number().int().min(1).max(1440).default(30) })
    .strict();

export const aiRoutingUpdateSchema = z
    .object({
        enabled: z.boolean().optional(),
        mode: z.enum(['round-robin', 'auto-routing']).optional(),
        rotateModels: z.boolean().optional(),
        maxAttempts: z.number().int().min(1).max(10).optional(),
        retryDelayMs: z.number().int().min(0).max(60000).optional(),
        requestTimeoutMs: z.number().int().min(100).max(300000).optional(),
    })
    .strict();

export const aiCompleteBodySchema = z
    .object({
        prompt: z.string().trim().min(1).max(4000),
        system: z.string().trim().max(4000).optional(),
        providerId: z.string().trim().max(160).optional(),
        model: z.string().trim().max(200).optional(),
        json: z.boolean().optional(),
        maxTokens: z.number().int().min(1).max(8000).optional(),
    })
    .strict();

const settingsPatchSchema = z.record(z.unknown()).refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one settings section.',
});

export const settingsStudioPatchSchema = z.object({ settings: settingsPatchSchema }).strict();

export const presetBodySchema = z
    .object({
        name: catalogName,
        description: catalogDescription,
        settings: z.record(z.unknown()).optional(),
        isDefault: z.boolean().optional(),
    })
    .strict();
export const presetUpdateBodySchema = presetBodySchema.partial().strict();

export const importAssetBodySchema = z
    .object({
        path: z.string().trim().min(1).max(4096),
    })
    .strict();

export const projectSettingsBodySchema = z
    .object({ settings: z.record(z.unknown()), replace: z.boolean().optional() })
    .strict();

export const cloneProjectSettingsSchema = z
    .object({ toProjectId: z.string().trim().min(3).max(160) })
    .strict();

export const settingsImportBodySchema = z
    .object({ bundle: z.unknown(), mode: z.enum(['merge', 'replace']).default('merge') })
    .strict();

export const settingsEffectiveQuerySchema = z
    .object({
        projectId: z.string().trim().min(1).max(160).optional(),
        presetId: z.string().trim().min(1).max(160).optional(),
    })
    .strict();

export const directorSettingsUpdateSchema = z
    .object({
        enabled: z.boolean().optional(),
        providerId: z.string().trim().max(200).nullable().optional(),
        hookFirst: z.boolean().optional(),
        variablePacing: z.boolean().optional(),
        directionLanguage: z.enum(['ar', 'en']).optional(),
    })
    .strict();

export const directorPreviewBodySchema = z
    .object({
        script: z.string().trim().min(10).max(20000),
        title: z.string().trim().max(200).optional(),
        orientation: z.enum(['portrait', 'landscape', 'square']).optional(),
        language: z.enum(['ar', 'en']).optional(),
        jCutSec: z.number().min(0).max(5).optional(),
        crossfadeSec: z.number().min(0).max(5).optional(),
    })
    .strict();

// ─── Editor operations (Gap I: drive the assistant from HTTP/UI) ───

export const critiqueBodySchema = z
    .object({
        mp4Path: z.string().trim().max(2048).optional(),
    })
    .strict();

export const reviseBodySchema = z
    .object({
        notes: z.string().trim().min(3).max(2000),
        scope: z.enum(['full', 'music', 'captions', 'visuals']).optional(),
        hints: z
            .array(
                z.object({
                    scope: z.enum(['script', 'music', 'visuals', 'captions', 'color', 'other']),
                    scene: z.number().int().min(1).max(50).optional(),
                    detail: z.string().trim().min(1).max(1000),
                }),
            )
            .max(20)
            .optional(),
        autoCritique: z.boolean().optional(),
    })
    .strict();

export const editorOpBodySchema = z
    .object({
        input: z.string().trim().min(1).max(2048),
        target: z.string().trim().max(16).optional(),
        fps: z.number().int().min(1).max(60).optional(),
        width: z.number().int().min(16).max(7680).optional(),
        mode: z.enum(['both', 'video', 'audio']).optional(),
        url: z.string().trim().max(2048).optional(),
        topic: z.string().trim().min(1).max(500).optional(),
        voice: z.string().trim().max(120).optional(),
    })
    .strict();

export const restitchBodySchema = z
    .object({
        sceneNumber: z.number().int().min(1).max(50),
        sceneClip: z.string().trim().min(1).max(2048),
        masterMp4: z.string().trim().min(1).max(2048).optional(),
    })
    .strict();

export const listFilesQuerySchema = z
    .object({
        path: z.string().trim().max(2048).optional(),
    })
    .strict();

export const pickFileBodySchema = z
    .object({
        sourcePath: z.string().trim().min(1).max(2048),
        type: z.enum(['music', 'personalAudio', 'media', 'asset']).default('media'),
    })
    .strict();

export const viewFileQuerySchema = z
    .object({
        path: z.string().trim().min(1).max(2048),
    })
    .strict();

export const assetFilenameParamsSchema = z
    .object({
        filename: safeFilenameSchema,
    })
    .strict();

export const saveToBodySchema = z
    .object({
        sourcePath: z.string().trim().min(1).max(2048),
        targetDirectory: z.string().trim().min(1).max(2048),
    })
    .strict();

export const socialDownloadBodySchema = z
    .object({
        url: z.string().trim().url().min(1).max(2048),
        mode: z.enum(['both', 'video', 'audio']).default('both'),
    })
    .strict();
