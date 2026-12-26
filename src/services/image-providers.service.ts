/**
 * Unified image-provider registry across the two independent sources:
 *   - VideoAI internal providers (already stored with encrypted keys)
 *   - FreeLLMAPI routers (OpenAI-compatible; image support only via discovery)
 *
 * Nothing here touches the network except `discover()`, which is explicit and
 * uses only free GET probes. The listing is read-only and never returns keys.
 */

import {
    aiProviderRepository,
    type AiProviderRepository,
    type AiProviderStatus,
    type PublicProvider,
} from '../infrastructure/persistence/ai-provider-repository.js';
import {
    getPreset,
    protocolFor,
    requiresApiKey,
    supportsCapability,
} from '../lib/ai/provider-catalog.js';
import { resolveCustomHandler } from '../lib/ai/image-providers/custom-image.js';
import {
    discoverFreeLlmImageSupport,
    looksLikeImageModel,
    type FreeLlmImageDiscovery,
} from './llm/freellmapi-image.js';

export type ImageProviderSource = 'VideoAI' | 'FreeLLMAPI';

/** Distinguishes connected / image-capable / chat-only / incompatible. */
export type ImageSupport = 'declared' | 'candidate' | 'chat-only' | 'incompatible' | 'unknown';

export const FREELLM_KINDS = new Set(['freellmapi', 'freellmapi-extended']);

export type UnifiedImageProvider = {
    id: string;
    providerId: string;
    source: ImageProviderSource;
    name: string;
    kind: string;
    model: string;
    protocol: string;
    imageSupport: ImageSupport;
    supportsImageGeneration: boolean;
    connected: boolean;
    status: AiProviderStatus;
    hasApiKey: boolean;
    apiKeyHint?: string;
    requiresApiKey: boolean;
    isLocal: boolean;
    priority: number;
    isDefault: boolean;
    enabled: boolean;
    lastTestAt?: string;
    lastTestResult: 'ok' | 'failed' | 'unknown';
    lastUsedAt?: string;
    lastError?: string;
    excludedUntil?: string;
    note?: string;
};

function isLocalKind(kind: string): boolean {
    return getPreset(kind)?.group === 'local' || requiresApiKey(kind) === false;
}

/** True when gen-image has a concrete adapter for this provider kind/protocol. */
export function imageAdapterAvailable(provider: Pick<PublicProvider, 'kind' | 'imageAdapter'>): boolean {
    const protocol = protocolFor(provider.kind);
    if (protocol === 'openai') return true;
    return Boolean(resolveCustomHandler(provider.kind, provider.imageAdapter));
}

export function toUnifiedImageProvider(provider: PublicProvider): UnifiedImageProvider {
    const isFreeLlm = FREELLM_KINDS.has(provider.kind);
    const declared = supportsCapability(provider.kind, 'image-generation');
    const adapter = imageAdapterAvailable(provider);
    // Local ComfyUI generates through COMFYUI_URL in gen-image, independent of a
    // per-record base URL; keep it "declared" and distinct from cloud Comfy.
    const localComfy = provider.kind === 'comfyui';

    let imageSupport: ImageSupport;
    let note: string | undefined;
    if (localComfy) {
        imageSupport = 'declared';
        note = 'Local ComfyUI via COMFYUI_URL; cloud Comfy services are separate.';
    } else if (isFreeLlm) {
        // FreeLLMAPI routes are chat-first. Only a discovered image model plus a
        // present images route makes it a candidate; never "declared" or proven.
        if (adapter && provider.models.some(looksLikeImageModel)) {
            imageSupport = 'candidate';
            note = 'Image model detected; confirm with an explicit image test (spends credits).';
        } else {
            imageSupport = 'unknown';
            note = 'Run image discovery to check for an images route and image models.';
        }
    } else if (!declared) {
        imageSupport = 'chat-only';
    } else if (!adapter) {
        imageSupport = 'incompatible';
        note = `No image adapter for "${provider.kind}" (protocol ${protocolFor(provider.kind)}).`;
    } else {
        imageSupport = 'declared';
    }

    const lastTestResult: 'ok' | 'failed' | 'unknown' =
        provider.status === 'healthy' ? 'ok' : provider.status === 'failed' ? 'failed' : 'unknown';

    return {
        id: provider.id,
        providerId: provider.id,
        source: isFreeLlm ? 'FreeLLMAPI' : 'VideoAI',
        name: provider.name,
        kind: provider.kind,
        model: provider.model,
        protocol: protocolFor(provider.kind),
        imageSupport,
        supportsImageGeneration: imageSupport === 'declared' || imageSupport === 'candidate',
        connected: provider.status === 'healthy',
        status: provider.status,
        hasApiKey: Boolean(provider.hasApiKey),
        apiKeyHint: provider.apiKeyHint,
        requiresApiKey: requiresApiKey(provider.kind),
        isLocal: isLocalKind(provider.kind),
        priority: provider.priority ?? 999,
        isDefault: Boolean(provider.isDefault),
        enabled: Boolean(provider.enabled),
        lastTestAt: provider.lastTestAt,
        lastTestResult,
        lastUsedAt: provider.lastUsedAt,
        lastError: provider.lastError,
        excludedUntil: provider.excludedUntil,
        note,
    };
}

export function unifiedImageProviders(providers: PublicProvider[]): UnifiedImageProvider[] {
    return providers
        .map(toUnifiedImageProvider)
        .sort(
            (a, b) =>
                Number(b.isDefault) - Number(a.isDefault) ||
                a.priority - b.priority ||
                a.name.localeCompare(b.name),
        );
}

export type RankedCandidate = { id: string; reason: string };

export type ImageRankResult = {
    ordered: UnifiedImageProvider[];
    skipped: RankedCandidate[];
};

/**
 * Smart selection order. Honours the user's default + priority, keeps only
 * providers that can actually generate images, drops missing keys and cooling
 * providers, and never falls back to a *different paid* provider without
 * explicit consent (local/free fallbacks are always allowed).
 */
export function rankImageCandidates(
    rows: UnifiedImageProvider[],
    options: { allowPaidFallback?: boolean; now?: number } = {},
): ImageRankResult {
    const now = options.now ?? Date.now();
    const skipped: RankedCandidate[] = [];
    const usable: UnifiedImageProvider[] = [];

    for (const row of rows) {
        if (!row.enabled) {
            skipped.push({ id: row.id, reason: 'disabled' });
            continue;
        }
        if (!row.supportsImageGeneration) {
            skipped.push({ id: row.id, reason: row.imageSupport === 'chat-only' ? 'chat-only' : 'incompatible' });
            continue;
        }
        if (row.requiresApiKey && !row.hasApiKey) {
            skipped.push({ id: row.id, reason: 'missing-key' });
            continue;
        }
        if (row.excludedUntil && Date.parse(row.excludedUntil) > now) {
            skipped.push({ id: row.id, reason: 'cooling-down' });
            continue;
        }
        usable.push(row);
    }

    usable.sort(
        (a, b) =>
            Number(b.isDefault) - Number(a.isDefault) ||
            a.priority - b.priority ||
            a.name.localeCompare(b.name),
    );

    if (usable.length === 0) return { ordered: [], skipped };

    const [first, ...rest] = usable;
    if (rest.length === 0) return { ordered: [first], skipped };

    const allowPaid = options.allowPaidFallback === true;
    const ordered = [first];
    for (const row of rest) {
        if (!allowPaid && !row.isLocal) {
            skipped.push({ id: row.id, reason: 'paid-fallback-needs-consent' });
            continue;
        }
        ordered.push(row);
    }
    return { ordered, skipped };
}

export class ImageProvidersService {
    constructor(private readonly repo: AiProviderRepository = aiProviderRepository) {}

    list(): UnifiedImageProvider[] {
        return unifiedImageProviders(this.repo.all());
    }

    rank(options: { allowPaidFallback?: boolean } = {}): ImageRankResult {
        return rankImageCandidates(this.list(), options);
    }

    /**
     * Explicit, free discovery of a router's image support. Only GET probes; it
     * never generates and never spends credits. Records connection health and
     * discovered models, but never marks image generation "confirmed".
     */
    async discover(id: string): Promise<FreeLlmImageDiscovery> {
        const record = this.repo.get(id);
        const key = this.repo.secret(id);
        const result = await discoverFreeLlmImageSupport({ baseUrl: record.baseUrl, apiKey: key });
        const models = Array.from(new Set([...(record.models || []), ...result.models]));
        this.repo.update(id, {
            models,
            status: result.reachable ? 'healthy' : 'failed',
            lastTestAt: result.checkedAt,
            lastError: result.reachable ? undefined : result.reason,
        });
        return result;
    }
}

export const imageProvidersService = new ImageProvidersService();
