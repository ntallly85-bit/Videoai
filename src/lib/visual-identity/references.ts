/**
 * Reference-image preparation.
 *
 * Most image vendors accept a single conditioning image, but an identity often
 * has several (face, outfit, logo). Rather than special-casing every vendor, we
 * compose the references into one square collage locally with `sharp` and send
 * that. Falls back to the first readable image when sharp is unavailable.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { logInfo } from '../../shared/logging/runtime-logging.js';
import { resolveProjectPath, resolveWorkspacePath } from '../../shared/runtime/paths.js';
import { identityReferenceImages } from './prompt.js';
import type { VisualIdentityProfile } from './types.js';

export type ReferenceStrategy = 'collage' | 'first' | 'all';

const COLLAGE_PREFIX = 'videoai-identity-refs-';
const DEFAULT_CELL = 512;
const MAX_CELLS = 4;

export function referenceStrategy(profile?: VisualIdentityProfile | null): ReferenceStrategy {
    const strategy = profile?.character?.referenceStrategy;
    return strategy === 'first' || strategy === 'all' || strategy === 'collage' ? strategy : 'collage';
}

export function resolveReferencePath(ref: string): string | null {
    const candidates = path.isAbsolute(ref) ? [ref] : [resolveWorkspacePath(ref), resolveProjectPath(ref)];
    return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

async function buildCollage(files: string[], cell: number): Promise<string | null> {
    try {
        const { default: sharp } = await import('sharp');
        // A square canvas keeps the conditioning image predictable for vendors
        // that assume square inputs; unused cells stay as background.
        const cols = files.length === 1 ? 1 : 2;
        const rows = files.length === 1 ? 1 : 2;
        const composites = [];
        for (let index = 0; index < files.length; index += 1) {
            const tile = await sharp(files[index])
                .rotate()
                .resize(cell, cell, { fit: 'cover', position: 'attention' })
                .png()
                .toBuffer();
            composites.push({
                input: tile,
                left: (index % cols) * cell,
                top: Math.floor(index / cols) * cell,
            });
        }
        const out = path.join(
            os.tmpdir(),
            `${COLLAGE_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`,
        );
        await sharp({
            create: { width: cols * cell, height: rows * cell, channels: 3, background: { r: 18, g: 18, b: 22 } },
        })
            .composite(composites)
            .png()
            .toFile(out);
        return out;
    } catch (error) {
        logInfo(`[IDENTITY] reference collage failed, using the first image: ${(error as Error)?.message ?? error}`);
        return null;
    }
}

/**
 * Resolve identity references into the list a provider should receive.
 * `collage` (default) merges up to 4 images into one tile; `first` sends one;
 * `all` sends every readable path (vendors that accept arrays).
 */
export async function prepareReferenceImages(
    profile?: VisualIdentityProfile | null,
    options: { max?: number; cell?: number } = {},
): Promise<string[]> {
    const strategy = referenceStrategy(profile);
    const resolved = identityReferenceImages(profile)
        .map(resolveReferencePath)
        .filter((ref): ref is string => Boolean(ref));
    if (resolved.length === 0) return [];

    const max = Math.max(1, Math.min(MAX_CELLS, options.max ?? MAX_CELLS));
    if (strategy === 'first') return resolved.slice(0, 1);
    if (strategy === 'all') return resolved.slice(0, max);
    if (resolved.length === 1) return resolved;

    const collage = await buildCollage(resolved.slice(0, max), options.cell ?? DEFAULT_CELL);
    return collage ? [collage] : resolved.slice(0, 1);
}

/** Delete collages created by `prepareReferenceImages` (never user files). */
export function disposePreparedReferences(paths: string[]): void {
    for (const ref of paths) {
        if (path.basename(ref).startsWith(COLLAGE_PREFIX)) {
            try {
                fs.rmSync(ref, { force: true });
            } catch {
                // best-effort cleanup
            }
        }
    }
}
