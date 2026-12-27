import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { BadRequestError } from './errors.js';
import { imageExtensionFor } from './gen-image.js';
import { resolveProjectPath } from '../shared/runtime/paths.js';

/** A scene still is uploaded as base64 JSON; cap it well below the parser limit. */
export const MAX_SCENE_ASSET_BYTES = 20 * 1024 * 1024;

/** Strip an optional `data:image/...;base64,` prefix and return the image bytes. */
export function decodeUploadedImage(payload: string): Buffer {
    const comma = payload.indexOf(',');
    const base64 = payload.startsWith('data:') && comma > 0 ? payload.slice(comma + 1) : payload;
    const bytes = Buffer.from(base64.replace(/\s+/g, ''), 'base64');
    if (bytes.length === 0) throw new BadRequestError('The uploaded file is empty.');
    if (bytes.length > MAX_SCENE_ASSET_BYTES) {
        throw new BadRequestError(`The uploaded image is larger than ${MAX_SCENE_ASSET_BYTES / (1024 * 1024)}MB.`);
    }
    if (!imageExtensionFor(bytes)) {
        throw new BadRequestError('The uploaded file is not a PNG, JPEG, WEBP or GIF image.');
    }
    return bytes;
}

export type StoredSceneAsset = {
    /** File name inside input/visuals/ — this is what a scene stores as localAsset. */
    name: string;
    /** Browsable URL served by the static /assets/input mount. */
    url: string;
    absolutePath: string;
    bytes: number;
};

/**
 * Persist an uploaded still in input/visuals/, the same folder the pipeline
 * reads `localAsset` from, so an attached image and a generated one are
 * interchangeable and independent.
 */
export function storeSceneAsset(sceneIndex: number, bytes: Buffer, targetDir?: string): StoredSceneAsset {
    const ext = imageExtensionFor(bytes);
    if (!ext) throw new BadRequestError('The uploaded file is not a PNG, JPEG, WEBP or GIF image.');

    const digest = createHash('sha1').update(bytes).digest('hex').slice(0, 10);
    const name = `scene-${sceneIndex + 1}-${digest}.${ext}`;
    const dir = targetDir ?? resolveProjectPath('input', 'visuals');
    fs.mkdirSync(dir, { recursive: true });

    const absolutePath = path.join(dir, name);
    const temporary = `${absolutePath}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(temporary, bytes, { flag: 'w' });
        fs.renameSync(temporary, absolutePath);
    } catch (error) {
        try { fs.rmSync(temporary, { force: true }); } catch { /* keep the write error */ }
        throw error;
    }

    return { name, url: `/assets/input/visuals/${name}`, absolutePath, bytes: bytes.length };
}
