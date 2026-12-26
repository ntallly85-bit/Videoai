/**
 * Unified image-provider registry across the two independent sources:
 *   - VideoAI internal providers (already stored with encrypted keys)
 *   - FreeLLMAPI routers (OpenAI-compatible; image support only via discovery)
 *
 * Nothing here touches the network except `discover()` / `refreshRouters()`,
 * which are explicit and use only free GET probes. The listing is read-only and
 * never returns keys.
 */

import {
    aiProviderRepository,
    type AiProviderRepository,
    type AiProviderStatus,
    type PublicProvider,
    type StoredImageSupport,
} from '../infrastructure/persistence/ai-provider-repository.js';
import {
    getPreset,
    protocolFor,
    requiresApiKey,
    supportsCapability,
} from '../lib/ai/provider-catalog.js';
import { imageModelIds, isImageModelId } from '../lib/ai/image-models.js';
import { resolveCustomHandler } from '../lib/ai/image-providers/custom-image.js';
import {
    discoverFreeLlmImageSupport,
    type FreeLlmImageDiscovery,
} from './llm/freellmapi-image.js';

export type ImageProviderSource = 'VideoAI' | 'FreeLLMAPI';

/** Distinguishes connected / image-capable / chat-only / incompatible. */
export type ImageSupport = 'verified' | 'declared' | 'candidate' | 'chat-only' | 'incompatible' | 'unknown';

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
    /** Image-generator model ids known for this provider (never keys). */
    imageModels: string[];
    /** Model the generator will request ("auto" for router-wide routing). */
    effectiveModel: string;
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

/**
 * FreeLLMAPI is chat-first: it is image-capable only when a discovery found an
 * `/images/generations` route (which accepts `model: "auto"`), the router lists
 * an image-generator model id, the saved model is itself a generator, or an
 * explicit image test succeeded. Vision and chat ids never qualify.
 */
export function freeLlmImageState(provider: PublicProvider): { support: ImageSupport; note?: string } {
    const stored: StoredImageSupport | undefined = provider.imageSupport;
    const discovered = imageModelIds([
        ...(stored?.models ?? []),
        ...(provider.models ?? []),
    ]);
    const explicitImageModel = isImageModelId(provider.model);

    if (stored?.verifiedAt) {
        return { support: 'verified', note: `Image generation confirmed by a real request at ${stored.verifiedAt}.` };
    }
    if (stored?.endpoint === 'unsupported') {
        return {
            support: 'incompatible',
            note: 'The router has no /images/generations route; image generation is not available through it.',
        };
    }
    if (discovered.length > 0) {
        return { support: 'candidate', note: `Image model(s) listed: ${discovered.slice(0, 4).join(', ')}.` };
    }
    if (stored?.endpoint === 'supported') {
        return {
            support: 'candidate',
            note: 'Images route present; it accepts model "auto". Run an image test to confirm.',
        };
    }
    if (explicitImageModel) {
        return { support: 'candidate', note: `Saved model "${provider.model}" is an image generator.` };
    }
    if (stored?.checkedAt) {
        return { support: 'unknown', note: 'Discovery ran but found no images route or image model yet.' };
    }
    return { support: 'unknown', note: 'Run image discovery to check for an images route and image models.' };
}

/** The model id to send for this provider ("auto" routes inside FreeLLMAPI). */
export function effectiveImageModel(provider: Pick<PublicProvider, 'kind' | 'model'>): string {
    if (FREELLM_KINDS.has(provider.kind)) {
        return isImageModelId(provider.model) ? provider.model : 'auto';
    }
    return provider.model;
}

export function toUnifiedImageProvider(provider: PublicProvider): UnifiedImageProvider {
    const isFreeLlm = FREELLM_KINDS.has(provider.kind);
    // A record-level adapter (or a data-driven spec) is itself a declaration,
    // even for a vendor kind that is not in the catalog.
    const customHandler = Boolean(resolveCustomHandler(provider.kind, provider.imageAdapter));
    const declared = supportsCapability(provider.kind, 'image-generation') || customHandler;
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
        const state = adapter
            ? freeLlmImageState(provider)
            : { support: 'incompatible' as ImageSupport, note: `No image adapter for "${provider.kind}".` };
        imageSupport = state.support;
        note = state.note;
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
        supportsImageGeneration: ['verified', 'declared', 'candidate'].includes(imageSupport),
        imageModels: imageModelIds([...(provider.models ?? []), ...(provider.imageSupport?.models ?? [])]),
        effectiveModel: effectiveImageModel(provider),
        connected: provider.status === 'healthy',
        status: provider.status,
        hasApiKey: Boolean(provider.hasApiKey || provider.apiKeyHint || (provider.credentials?.length ?? 0) > 0),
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
 * providers, and caps the chain so a broken setup can never loop. Fallback
 * across the configured providers is on by default (each is tried at most
 * once); `allowPaidFallback: false` restricts the chain to local providers.
 */
export function rankImageCandidates(
    rows: UnifiedImageProvider[],
    options: { allowPaidFallback?: boolean; now?: number; maxCandidates?: number } = {},
): ImageRankResult {
    const now = options.now ?? Date.now();
    const allowPaid = options.allowPaidFallback !== false;
    const maxCandidates = Math.max(1, options.maxCandidates ?? 5);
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

    const allowed = allowPaid ? usable : usable.filter((row) => row.isLocal);
    if (!allowPaid) {
        for (const row of usable) {
            if (!row.isLocal) skipped.push({ id: row.id, reason: 'paid-fallback-disabled' });
        }
    }
    return { ordered: allowed.slice(0, maxCandidates), skipped };
}

function toStoredImageSupport(result: FreeLlmImageDiscovery, previous?: StoredImageSupport): StoredImageSupport {
    const keepVerified = previous?.verifiedAt && result.imagesEndpoint !== 'unsupported' ? previous.verifiedAt : undefined;
    return {
        endpoint: result.imagesEndpoint,
        models: result.imageModels,
        autoModel: result.autoModelAvailable,
        checkedAt: result.checkedAt,
        ...(keepVerified ? { verifiedAt: keepVerified } : {}),
        ...(result.reason ? { error: result.reason } : {}),
    };
}

export class ImageProvidersService {
    constructor(private readonly repo: AiProviderRepository = aiProviderRepository) {}

    list(): UnifiedImageProvider[] {
        return unifiedImageProviders(this.repo.all());
    }

    rank(options: { allowPaidFallback?: boolean; maxCandidates?: number } = {}): ImageRankResult {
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
        // Keep the chat model list free of image ids: it drives text rotation.
        const models = Array.from(new Set([
            ...(record.models || []),
            ...result.models.filter((model) => !isImageModelId(model)),
        ]));
        this.repo.update(id, {
            models,
            imageSupport: toStoredImageSupport(result, record.imageSupport),
            status: result.reachable ? 'healthy' : 'failed',
            lastTestAt: result.checkedAt,
            lastError: result.reachable ? undefined : result.reason,
        });
        return result;
    }

    /**
     * Probe routers whose cached discovery is missing or stale. Bounded (each
     * router once, sequential) and free: GET /models + a body-less GET on the
     * images route. Failures only mark the router unreachable; they never throw.
     */
    async refreshRouters(options: { ttlMs?: number; ids?: string[] } = {}): Promise<void> {
        const ttlMs = options.ttlMs ?? Math.max(0, Number(process.env.IMAGE_DISCOVERY_TTL_MS || 600_000));
        const wanted = options.ids ? new Set(options.ids) : null;
        const now = Date.now();
        const stale = this.repo.all().filter((provider) => {
            if (!provider.enabled) return false;
            if (!FREELLM_KINDS.has(provider.kind)) return false;
            if (wanted && !wanted.has(provider.id)) return false;
            if (provider.imageSupport?.verifiedAt) return false;
            if (!provider.hasApiKey) return false;
            const checkedAt = provider.imageSupport?.checkedAt;
            if (!checkedAt) return true;
            const age = now - Date.parse(checkedAt);
            return !Number.isFinite(age) || age > ttlMs;
        });
        for (const provider of stale) {
            try {
                await this.discover(provider.id);
            } catch {
                // Discovery is best-effort; ranking still sees the cached state.
            }
        }
    }

    /** Record that a real image request succeeded through this provider. */
    markImageVerified(id: string, at: string = new Date().toISOString()): void {
        const record = this.repo.find(id);
        if (!record) return;
        const previous = record.imageSupport;
        this.repo.update(id, {
            imageSupport: {
                endpoint: 'supported',
                models: previous?.models ?? [],
                autoModel: previous?.autoModel ?? true,
                checkedAt: previous?.checkedAt ?? at,
                verifiedAt: at,
            },
            status: 'healthy',
            lastTestAt: at,
            lastError: undefined,
        });
    }
}

export const imageProvidersService = new ImageProvidersService();
