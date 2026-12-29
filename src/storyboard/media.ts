import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../lib/errors';
import { runFfmpeg } from '../lib/ffmpeg';
import { resolveFfprobeBinary } from '../lib/video-verifier';
import { logWarn } from '../shared/logging/runtime-logging';
import {
    newAssetId,
    projectPaths,
    readAssetIndex,
    writeAssetIndex,
} from './paths';
import {
    STORYBOARD_LIMITS,
    type StoryboardAsset,
} from './types';

const execFileAsync = promisify(execFile);

export interface MediaProbe {
    width?: number;
    height?: number;
    durationSec?: number;
    pixFmt?: string;
    codec?: string;
    hasAlpha?: boolean;
    hasAudio?: boolean;
    hasVideo?: boolean;
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Identify an image by its magic bytes. Never trust the filename or the
 * client-provided Content-Type: an upload is only accepted when the payload
 * really is a decodable image.
 */
export function detectImageMime(buffer: Buffer): { mime: string; ext: string } | null {
    if (buffer.length >= 3 && buffer.subarray(0, 3).equals(JPEG)) return { mime: 'image/jpeg', ext: '.jpg' };
    if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG)) return { mime: 'image/png', ext: '.png' };
    if (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
        buffer.subarray(8, 12).toString('latin1') === 'WEBP'
    ) {
        return { mime: 'image/webp', ext: '.webp' };
    }
    if (buffer.length >= 6) {
        const head = buffer.subarray(0, 6).toString('latin1');
        if (head === 'GIF87a' || head === 'GIF89a') {
            throw new BadRequestError('صور GIF غير مدعومة. استخدم JPG أو PNG أو WebP.');
        }
    }
    if (buffer.length >= 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
        const brand = buffer.subarray(8, 12).toString('latin1');
        if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
            throw new BadRequestError(
                'صور HEIC من آيفون غير مدعومة مباشرة. حوّل الصورة إلى JPG من إعدادات الكاميرا أو من تطبيق الصور.',
            );
        }
    }
    return null;
}

export async function probeMedia(file: string, timeoutMs = 20000): Promise<MediaProbe> {
    const { stdout } = await execFileAsync(
        resolveFfprobeBinary(),
        ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
        { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout) as {
        streams?: Array<Record<string, unknown>>;
        format?: Record<string, unknown>;
    };
    const stream = (parsed.streams ?? []).find((entry) => entry.codec_type === 'video' || entry.codec_type === 'audio');
    const video = (parsed.streams ?? []).find((entry) => entry.codec_type === 'video');
    const audio = (parsed.streams ?? []).find((entry) => entry.codec_type === 'audio');
    const chosen = stream ?? video ?? audio;
    const durationRaw = Number(parsed.format?.duration ?? chosen?.duration ?? 0);
    const pixFmt = typeof chosen?.pix_fmt === 'string' ? chosen.pix_fmt : undefined;
    const codec = typeof chosen?.codec_name === 'string' ? chosen.codec_name : undefined;
    const probe: MediaProbe = {
        durationSec: Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : undefined,
        pixFmt,
        codec,
        hasAlpha: Boolean(pixFmt && /a|rgba|yuva|pal8/.test(pixFmt)),
        hasAudio: Boolean(audio),
        hasVideo: Boolean(video),
    };
    const width = Number(video?.width ?? 0);
    const height = Number(video?.height ?? 0);
    if (Number.isFinite(width) && width > 0) probe.width = width;
    if (Number.isFinite(height) && height > 0) probe.height = height;
    return probe;
}

function scaledDimensions(width: number, height: number, maxEdge: number): { width: number; height: number } {
    const longest = Math.max(width, height);
    if (longest <= maxEdge) return { width, height };
    const ratio = maxEdge / longest;
    return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/**
 * Normalise an uploaded photo once, at ingest time:
 *  - applies EXIF orientation (ffmpeg autorotate),
 *  - caps the long edge (memory + render speed on phones),
 *  - strips metadata (privacy: GPS/EXIF never reaches the render or the disk),
 *  - flattens transparency on white,
 *  - re-encodes as a baseline-friendly JPEG.
 */
export async function normalizeImage(source: string, destination: string, maxEdge = STORYBOARD_LIMITS.maxImageEdge): Promise<void> {
    const probe = await probeMedia(source);
    const width = probe.width ?? 0;
    const height = probe.height ?? 0;
    const target = scaledDimensions(width, height, maxEdge);
    const scale = `scale=${target.width}:${target.height}:flags=lanczos`;
    const filter = probe.hasAlpha
        ? `${scale},format=rgba,split[fg][bg];[bg]drawbox=c=white:t=fill[bgw];[bgw][fg]overlay=format=auto,format=yuvj420p`
        : `${scale},format=yuvj420p`;
    await runFfmpeg(
        ['-y', '-i', source, '-vf', filter, '-frames:v', '1', '-map_metadata', '-1', '-q:v', '2', destination],
        { timeoutMs: 60000 },
    );
}

export async function makeThumbnail(source: string, destination: string, width = 480): Promise<void> {
    await runFfmpeg(
        ['-y', '-i', source, '-vf', `scale=min(${width}\\,iw):-2:flags=lanczos`, '-frames:v', '1', '-q:v', '4', destination],
        { timeoutMs: 30000 },
    );
}

function sha256(buffer: Buffer): string {
    return createHash('sha256').update(buffer).digest('hex');
}

function assertUploadSize(buffer: Buffer, maxBytes: number, label: string): void {
    if (buffer.length === 0) throw new BadRequestError(`${label} فارغ (0 بايت).`);
    if (buffer.length > maxBytes) {
        throw new BadRequestError(`${label} أكبر من الحد المسموح (${Math.round(maxBytes / (1024 * 1024))}MB).`);
    }
}

function uniqueFilename(assetsDir: string, base: string, ext: string): string {
    let candidate = `${base}${ext}`;
    let counter = 1;
    while (fs.existsSync(path.join(assetsDir, candidate))) {
        candidate = `${base}-${counter}${ext}`;
        counter += 1;
    }
    return candidate;
}

export interface IngestedAsset {
    asset: StoryboardAsset;
    reused: boolean;
}

/** Validate + normalise + persist an uploaded photo for a storyboard project. */
export async function ingestImage(projectId: string, buffer: Buffer, originalName: string): Promise<IngestedAsset> {
    assertUploadSize(buffer, STORYBOARD_LIMITS.maxImageBytes, 'ملف الصورة');
    const detected = detectImageMime(buffer);
    if (!detected) {
        throw new BadRequestError('نوع الصورة غير مدعوم. المسموح: JPG أو PNG أو WebP.');
    }

    const paths = projectPaths(projectId);
    const index = readAssetIndex(projectId);
    const hash = sha256(buffer);
    const existing = index.assets.find((asset) => asset.kind === 'image' && asset.sha256 === hash);
    if (existing) return { asset: existing, reused: true };

    if (index.assets.filter((asset) => asset.kind === 'image').length >= STORYBOARD_LIMITS.maxImagesPerProject) {
        throw new BadRequestError(`الحد الأقصى ${STORYBOARD_LIMITS.maxImagesPerProject} صورة لكل مشروع.`);
    }

    fs.mkdirSync(paths.assetsDir, { recursive: true });
    fs.mkdirSync(paths.thumbsDir, { recursive: true });
    const assetId = newAssetId();
    const uploadTemp = path.join(paths.assetsDir, `.upload-${assetId}`);
    fs.writeFileSync(uploadTemp, buffer, { flag: 'wx' });

    try {
        let probe: MediaProbe;
        try {
            probe = await probeMedia(uploadTemp);
        } catch (error) {
            // A missing ffprobe is a server problem, not a bad upload.
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                throw new ServiceUnavailableError('ffprobe غير متاح على هذا الجهاز، لذا لا يمكن التحقق من الصور.');
            }
            throw new BadRequestError('الملف ليس صورة صالحة أو أنه تالف. جرّب صورة JPG أو PNG أخرى.');
        }
        if (!probe.width || !probe.height) {
            throw new BadRequestError('تعذّر قراءة أبعاد الصورة. تأكد أن الملف صورة صالحة.');
        }
        if ((probe.width * probe.height) > STORYBOARD_LIMITS.maxSourcePixels) {
            throw new BadRequestError('أبعاد الصورة كبيرة جدًا (أكثر من 80 ميجابكسل). صغّرها ثم أعد المحاولة.');
        }
        if (Math.max(probe.width, probe.height) > 20000) {
            throw new BadRequestError('أبعاد الصورة أكبر من الحد المسموح.');
        }

        const filename = uniqueFilename(paths.assetsDir, assetId, '.jpg');
        const destination = path.join(paths.assetsDir, filename);
        const partial = `${destination}.part.jpg`;
        await normalizeImage(uploadTemp, partial);
        fs.renameSync(partial, destination);
        await makeThumbnail(destination, path.join(paths.thumbsDir, `${assetId}.jpg`));

        const normalizedProbe = await probeMedia(destination);
        const asset: StoryboardAsset = {
            id: assetId,
            kind: 'image',
            filename,
            originalName: path.basename(originalName || 'photo').slice(0, 120),
            mime: 'image/jpeg',
            sizeBytes: fs.statSync(destination).size,
            sha256: hash,
            width: normalizedProbe.width,
            height: normalizedProbe.height,
            createdAt: new Date().toISOString(),
        };
        index.assets.push(asset);
        writeAssetIndex(projectId, index);
        return { asset, reused: false };
    } finally {
        try {
            fs.unlinkSync(uploadTemp);
        } catch {
            /* temp file already gone */
        }
    }
}

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus'] as const;

export function audioExtensionFor(name: string): string | null {
    const ext = path.extname(name || '').toLowerCase();
    return (AUDIO_EXTENSIONS as readonly string[]).includes(ext) ? ext : null;
}

export async function ingestAudio(projectId: string, buffer: Buffer, originalName: string): Promise<IngestedAsset> {
    assertUploadSize(buffer, STORYBOARD_LIMITS.maxAudioBytes, 'ملف الصوت');
    const ext = audioExtensionFor(originalName);
    if (!ext) {
        throw new BadRequestError('صيغة الصوت غير مدعومة. المسموح: MP3 أو WAV أو M4A أو OGG.');
    }

    const paths = projectPaths(projectId);
    const index = readAssetIndex(projectId);
    const hash = sha256(buffer);
    const existing = index.assets.find((asset) => asset.kind === 'audio' && asset.sha256 === hash);
    if (existing) return { asset: existing, reused: true };

    fs.mkdirSync(paths.audioDir, { recursive: true });
    const assetId = newAssetId();
    const filename = `${assetId}${ext}`;
    const destination = path.join(paths.audioDir, filename);
    const temp = `${destination}.part`;
    fs.writeFileSync(temp, buffer, { flag: 'wx' });

    try {
        let probe: MediaProbe;
        try {
            probe = await probeMedia(temp);
        } catch {
            throw new BadRequestError('تعذّر قراءة الملف الصوتي. تأكد أن الملف صوت صالح.');
        }
        if (!probe.hasAudio) {
            throw new BadRequestError('الملف لا يحتوي على مسار صوتي. ارفع ملف صوت أو فيديو يحتوي على صوت.');
        }
        if (!probe.durationSec) {
            throw new BadRequestError('تعذّر تحديد مدة الملف الصوتي.');
        }
        if (probe.durationSec > STORYBOARD_LIMITS.maxAudioSeconds) {
            throw new BadRequestError(`مدة المقطع الصوتي تتجاوز ${STORYBOARD_LIMITS.maxAudioSeconds} ثانية.`);
        }
        fs.renameSync(temp, destination);
        const asset: StoryboardAsset = {
            id: assetId,
            kind: 'audio',
            filename,
            originalName: path.basename(originalName || 'audio').slice(0, 120),
            mime: `audio/${ext.replace('.', '')}`,
            sizeBytes: fs.statSync(destination).size,
            sha256: hash,
            durationSec: probe.durationSec,
            createdAt: new Date().toISOString(),
        };
        index.assets.push(asset);
        writeAssetIndex(projectId, index);
        return { asset, reused: false };
    } finally {
        try {
            fs.unlinkSync(temp);
        } catch {
            /* temp file already gone */
        }
    }
}

export function assetFilePath(projectId: string, asset: StoryboardAsset): string {
    const paths = projectPaths(projectId);
    return asset.kind === 'audio' ? path.join(paths.audioDir, asset.filename) : path.join(paths.assetsDir, asset.filename);
}

export function assetThumbPath(projectId: string, asset: StoryboardAsset): string {
    return path.join(projectPaths(projectId).thumbsDir, `${asset.id}.jpg`);
}

export function requireAsset(projectId: string, assetId: string): StoryboardAsset {
    const asset = readAssetIndex(projectId).assets.find((entry) => entry.id === assetId);
    if (!asset) throw new NotFoundError('الصورة أو الملف الصوتي غير موجود في هذا المشروع.');
    return asset;
}

/** Delete a stored asset. Refuses while the storyboard still references it. */
export function deleteAsset(projectId: string, assetId: string, referenced: boolean): void {
    if (referenced) {
        throw new BadRequestError('لا يمكن حذف أصل مستخدم في لوحة القصة. احذفه من المشاهد أولًا.');
    }
    const index = readAssetIndex(projectId);
    const asset = index.assets.find((entry) => entry.id === assetId);
    if (!asset) throw new NotFoundError('الأصل غير موجود.');
    for (const file of [assetFilePath(projectId, asset), assetThumbPath(projectId, asset)]) {
        try {
            fs.unlinkSync(file);
        } catch {
            logWarn('[STORYBOARD] asset file already missing', file);
        }
    }
    index.assets = index.assets.filter((entry) => entry.id !== assetId);
    writeAssetIndex(projectId, index);
}
