import * as fs from 'node:fs';
import * as path from 'node:path';
import { Request, Response } from 'express';
import { z } from 'zod';
import { BadRequestError } from '../../lib/errors';
import { logWarn } from '../../shared/logging/runtime-logging';
import { ffmpegPath } from '../../lib/ffmpeg';
import {
    addAudio,
    addImage,
    createProject,
    deleteProject,
    getBundle,
    getProject,
    listProjects,
    previewFilePath,
    removeAsset,
    removeItem,
    renderPreview,
    renderProject,
    updateProject,
} from '../../storyboard/service';
import { assetFilePath, assetThumbPath, requireAsset } from '../../storyboard/media';
import { ffmpegSupportsFilter } from '../../storyboard/render';
import { narrationCapabilities, listElevenLabsVoices, synthesizeNarration } from '../../storyboard/audio/providers';
import { detectLocalTts } from '../../storyboard/audio/local';
import { resolveCaptionFont } from '../../storyboard/ass';
import { storyboardRoot } from '../../storyboard/paths';
import { STORYBOARD_LIMITS, storyboardProjectUpdateSchema } from '../../storyboard/types';

export const projectIdParamsSchema = z.object({ projectId: z.string().regex(/^sb_[a-z0-9]{8,40}$/) });
export const assetParamsSchema = projectIdParamsSchema.extend({ assetId: z.string().regex(/^as_[a-z0-9]{8,40}$/) });

const uploadQuerySchema = z.object({ name: z.string().trim().min(1).max(255).optional() });

const voicePreviewSchema = z
    .object({
        text: z.string().trim().min(1).max(400),
        provider: z.enum(['auto', 'local', 'elevenlabs']).optional(),
        voiceId: z.string().trim().max(120).optional(),
        rate: z.number().min(0.5).max(2).optional(),
    })
    .strict();

function originalName(req: Request): string {
    const fromQuery = typeof req.query.name === 'string' ? req.query.name : '';
    const fromHeader = typeof req.headers['x-filename'] === 'string' ? String(req.headers['x-filename']) : '';
    const raw = fromQuery || fromHeader || 'upload';
    // Strip any directory component supplied by the client; the stored name is
    // generated server-side anyway.
    return path.basename(decodeURIComponent(raw)).slice(0, 200) || 'upload';
}

export const getCapabilities = (_req: Request, res: Response) => {
    let ffmpegAvailable = false;
    try {
        ffmpegAvailable = Boolean(ffmpegPath());
    } catch {
        ffmpegAvailable = false;
    }
    const local = detectLocalTts(true);
    const captionFont = resolveCaptionFont();
    const filters = ffmpegAvailable
        ? {
              ass: ffmpegSupportsFilter('ass'),
              xfade: ffmpegSupportsFilter('xfade'),
              zoompan: ffmpegSupportsFilter('zoompan'),
              sidechaincompress: ffmpegSupportsFilter('sidechaincompress'),
          }
        : null;
    res.json({
        success: true,
        data: {
            enabled: process.env.STORYBOARD_ENABLED !== '0',
            ffmpeg: ffmpegAvailable,
            limits: STORYBOARD_LIMITS,
            narration: narrationCapabilities(),
            localEngines: {
                piper: { available: local.piper.available, reason: local.piper.reason },
                espeak: { available: local.espeak.available, reason: local.espeak.reason },
            },
            filters,
            captions: {
                font: captionFont.name,
                fontsDir: captionFont.fontsDir,
                arabicFontFound: Boolean(captionFont.fontsDir) || captionFont.fromEnv,
            },
        },
    });
};

export const listAllProjects = (_req: Request, res: Response) => {
    res.json({ success: true, data: listProjects() });
};

export const createProjectHandler = (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { title?: string };
    const project = createProject({ title: body.title });
    res.status(201).json({ success: true, data: getBundle(project.id) });
};

export const getProjectHandler = (req: Request, res: Response) => {
    res.json({ success: true, data: getBundle(String(req.params.projectId)) });
};

export const updateProjectHandler = (req: Request, res: Response) => {
    const update = storyboardProjectUpdateSchema.parse(req.body ?? {});
    updateProject(String(req.params.projectId), update);
    res.json({ success: true, data: getBundle(String(req.params.projectId)) });
};

export const deleteProjectHandler = (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    getProject(projectId);
    deleteProject(projectId);
    res.json({ success: true, message: 'تم حذف مشروع لوحة القصة.' });
};

export const uploadImageHandler = async (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new BadRequestError('لم تُرسل أي بيانات صورة.');
    }
    const result = await addImage(projectId, body, originalName(req));
    res.status(201).json({ success: true, data: { asset: result.asset, reused: result.item === null, bundle: getBundle(projectId) } });
};

export const uploadAudioHandler = async (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new BadRequestError('لم تُرسل أي بيانات صوتية.');
    }
    const asset = await addAudio(projectId, body, originalName(req));
    res.status(201).json({ success: true, data: { asset } });
};

export const deleteAssetHandler = (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    removeAsset(projectId, String(req.params.assetId));
    res.json({ success: true, data: getBundle(projectId) });
};

export const deleteItemHandler = (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const itemId = String(req.params.itemId);
    removeItem(projectId, itemId);
    res.json({ success: true, data: getBundle(projectId) });
};

export const assetThumbnailHandler = (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const asset = requireAsset(projectId, String(req.params.assetId));
    const file = asset.kind === 'image' ? assetThumbPath(projectId, asset) : assetFilePath(projectId, asset);
    if (!fs.existsSync(file)) throw new BadRequestError('لا توجد صورة مصغّرة لهذا الأصل.');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(path.resolve(file));
};

export const assetFileHandler = (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const asset = requireAsset(projectId, String(req.params.assetId));
    const file = assetFilePath(projectId, asset);
    if (!fs.existsSync(file)) throw new BadRequestError('الأصل مفقود من القرص.');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(path.resolve(file));
};

export const renderHandler = async (req: Request, res: Response) => {
    const result = await renderProject(String(req.params.projectId));
    res.status(202).json({ success: true, data: result });
};

export const previewHandler = async (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const result = await renderPreview(projectId);
    res.json({
        success: true,
        data: {
            url: `/api/storyboard/projects/${projectId}/preview.mp4?v=${Date.now()}`,
            cached: result.cached,
            durationSec: result.durationSec,
        },
    });
};

export const previewFileHandler = (req: Request, res: Response) => {
    const file = previewFilePath(String(req.params.projectId));
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.resolve(file));
};

export const voicesHandler = async (_req: Request, res: Response) => {
    const local = detectLocalTts(true);
    let elevenLabs: Array<{ id: string; name: string }> = [];
    let elevenLabsError: string | null = null;
    try {
        elevenLabs = await listElevenLabsVoices();
    } catch (error) {
        elevenLabsError = (error as Error).message;
        logWarn('[STORYBOARD] could not list ElevenLabs voices:', elevenLabsError);
    }
    res.json({
        success: true,
        data: {
            local: { available: Boolean(local.preferred), engine: local.preferred },
            elevenLabs: { configured: narrationCapabilities().elevenlabs.configured, voices: elevenLabs, error: elevenLabsError },
        },
    });
};

export const voicePreviewHandler = async (req: Request, res: Response) => {
    const body = voicePreviewSchema.parse(req.body ?? {});
    const outDir = path.join(storyboardRoot(), '.voice-preview');
    const result = await synthesizeNarration({
        text: body.text,
        outDir,
        provider: body.provider ?? 'auto',
        voiceId: body.voiceId,
        rate: body.rate,
        allowFallback: true,
    });
    pruneVoicePreviews(outDir);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Narration-Engine', result.engine);
    res.sendFile(path.resolve(result.path));
};

function pruneVoicePreviews(dir: string): void {
    try {
        const files = fs
            .readdirSync(dir)
            .filter((name) => name.startsWith('tts-'))
            .map((name) => ({ name, mtime: fs.statSync(path.join(dir, name)).mtimeMs }))
            .sort((left, right) => right.mtime - left.mtime);
        for (const stale of files.slice(6)) {
            fs.unlinkSync(path.join(dir, stale.name));
        }
    } catch {
        /* pruning is best effort */
    }
}

export { uploadQuerySchema };
