import { JsonCatalogRepository } from '../../infrastructure/persistence/catalog-repository.js';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';
import type { VisualIdentityProfile } from './types.js';

export type { VisualIdentityProfile } from './types.js';

const IDENTITY_FILE = resolveWorkspacePath('catalog', 'visual-identities.json');

export const visualIdentityRepository = new JsonCatalogRepository<VisualIdentityProfile>(IDENTITY_FILE);

/** Best-effort lookup used by the pipeline: an unknown id must never break a run. */
export function resolveVisualIdentity(id?: string | null): VisualIdentityProfile | undefined {
    if (!id) return undefined;
    try {
        return visualIdentityRepository.get(id);
    } catch {
        return undefined;
    }
}
