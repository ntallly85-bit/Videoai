/**
 * gen-image.ts — AI-GENERATED visual source (Feature A).
 *
 * Closes the gap vs Pixelle-Video / MoneyPrinterPlus, which ship AI image/video
 * generation (WAN/Kling/Seedream/ComfyUI). AVS's agentic pipeline is
 * stock-first by design (free, no-key, offline). This module adds OPTIONAL
 * `visualPreference: 'gen'` that, when configured, generates AI stills.
 *
 * Provider chain (identity-preserving):
 *   1. comfyui  -> local ComfyUI server (free, offline, no API key)
 *   2. api      -> a saved AI provider with the `image-generation` capability,
 *                  or an env-configured OpenAI/DashScope endpoint (keyed)
 *   3. stock    -> Openverse/Pexels (free)
 *   4. placeholder -> always works
 *
 * Identity-preserving rules:
 *   - ZERO effect when nothing is configured: every generate call returns '' so
 *     acquire.ts transparently falls back to stock + the offline placeholder.
 *   - A VisualIdentityProfile (character/brand/style) is merged into the prompt,
 *     its seed is forwarded, and its reference images drive image-to-image edits
 *     when the provider supports `image-reference`.
 *   - Network calls are bounded (timeout) and failures return '' (never throw),
 *     so a 4xx/rate-limit can never break a run.
 */

import * as fs from 'fs';
import * as path from 'path';
import { logInfo } from '../shared/logging/runtime-logging.js';
import { isSafeDevelopmentMode } from '../shared/runtime/safe-development-mode.js';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import {
    getPreset,
    protocolFor,
    requiresApiKey,
    supportsCapability,
    type ProviderProtocol,
} from './ai/provider-catalog.js';
import {
    composeIdentityPrompt,
    identityNegativePrompt,
    identityReferenceImages,
    identitySeed,
} from './visual-identity/prompt.js';
import { disposePreparedReferences, prepareReferenceImages } from './visual-identity/references.js';
import type { VisualIdentityProfile } from './visual-identity/types.js';
import {
    resolveCustomHandler,
    customImageSupportsReference,
    type GenericImageAdapterSpec,
} from './ai/image-providers/custom-image.js';

export interface GenImageOptions {
    /** Prompt built from scene keywords + voiceover. */
    prompt: string;
    /** Output directory for the generated still. */
    outDir: string;
    /** Filename (already scene-scoped), e.g. candidate_1.jpg. */
    filename: string;
    /** Aspect hint for sizing. */
    orientation?: 'portrait' | 'landscape' | 'square';
    /** Optional saved provider id (must expose image-generation). */
    providerId?: string;
    /** Optional visual identity applied to prompt, seed and reference images. */
    identity?: VisualIdentityProfile;
    /** Diagnostics: surface provider errors instead of silently falling back to stock. */
    strict?: boolean;
}

interface GenProvider {
    name: string;
    baseUrl: string;
    apiKey?: string;
    model: string;
    protocol: ProviderProtocol;
    supportsReference: boolean;
    /** Set for vendors with a bespoke image API (stability, fal, flux, …). */
    customKind?: string;
    /** Data-driven adapter supplied on the provider record. */
    customSpec?: GenericImageAdapterSpec;
}

const PRESETS: Record<string, { baseUrl: string; model: string; envKey: string }> = {
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1', envKey: 'OPENAI_API_KEY' },
    dashscope: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'wanx2.1-t2i-turbo', envKey: 'DASHSCOPE_API_KEY' },
};

function sizeFor(orientation?: string): string {
    return orientation === 'landscape' ? '1536x1024' : orientation === 'square' ? '1024x1024' : '1024x1536';
}

/** Attach provider/operation context so failures are traceable without exposing keys. */
function tagProviderError(error: unknown, provider: string, operation: string): Error {
    const err = error instanceof Error ? error : new Error(String(error));
    const tagged = err as Error & { provider?: string; operation?: string };
    if (!tagged.provider) tagged.provider = provider;
    if (!tagged.operation) tagged.operation = operation;
    return tagged;
}

/** Pixel size for vendors that take explicit width/height (multiples of 32). */
function pixelSizeFor(orientation?: string): { width: number; height: number } {
    if (orientation === 'landscape') return { width: 1344, height: 768 };
    if (orientation === 'square') return { width: 1024, height: 1024 };
    return { width: 768, height: 1344 };
}

function normalizeBaseUrl(value: string): string {
    return value.trim().replace(/\/+$/, '');
}

function resolveEnvProvider(): GenProvider | null {
    const chosen = (process.env.IMAGE_GEN_PROVIDER || 'openai').trim().toLowerCase();
    const preset = PRESETS[chosen] ?? PRESETS.openai;
    const key = process.env[preset.envKey] || process.env.IMAGE_GEN_API_KEY;
    if (!key) return null;
    return {
        name: chosen,
        baseUrl: process.env.IMAGE_GEN_BASE_URL || preset.baseUrl,
        apiKey: key,
        model: process.env.IMAGE_GEN_MODEL || preset.model,
        protocol: 'openai',
        supportsReference: true,
    };
}

/** Resolve a saved provider record that can generate images. */
function resolveRecordProvider(providerId: string): GenProvider | null {
    let record;
    try {
        record = aiProviderRepository.get(providerId);
    } catch {
        return null;
    }
    if (!record.enabled) return null;

    let key: string | undefined;
    try {
        key = aiProviderRepository.secret(record.id);
    } catch {
        return null;
    }
    if (requiresApiKey(record.kind) && !key) return null;

    const protocol = protocolFor(record.kind);
    const preset = getPreset(record.kind);
    const spec = (record as { imageAdapter?: GenericImageAdapterSpec }).imageAdapter;
    const customHandler = resolveCustomHandler(record.kind, spec);
    if (customHandler) {
        return {
            name: record.name,
            baseUrl: record.baseUrl,
            apiKey: key,
            model: record.model,
            protocol: 'custom',
            supportsReference: customImageSupportsReference(record.kind, spec),
            customKind: record.kind,
            customSpec: spec,
        };
    }
    if (protocol === 'custom') {
        logInfo(`[GEN-IMAGE] provider ${record.name} (${record.kind}) has no built-in or configured image adapter — falling back to stock`);
        return null;
    }

    if (protocol !== 'openai') {
        logInfo(`[GEN-IMAGE] provider ${record.name} uses the "${protocol}" protocol; only OpenAI-compatible and adapted vendors are supported here — falling back to stock`);
        return null;
    }
    if (preset && !preset.capabilities.includes('image-generation')) {
        logInfo(`[GEN-IMAGE] provider ${record.name} has no image-generation capability — falling back to stock`);
        return null;
    }
    return {
        name: record.name,
        baseUrl: record.baseUrl,
        apiKey: key,
        model: record.model,
        protocol,
        supportsReference: supportsCapability(record.kind, 'image-reference'),
    };
}

function resolveGenProvider(providerId?: string): GenProvider | null {
    if (providerId) return resolveRecordProvider(providerId);
    try {
        const configured = aiProviderRepository.all()
            .filter((provider) => provider.enabled && supportsCapability(provider.kind, 'image-generation'))
            .sort((left, right) => Number(right.isDefault) - Number(left.isDefault) || (left.priority ?? 999) - (right.priority ?? 999));
        for (const provider of configured) {
            const resolved = resolveRecordProvider(provider.id);
            if (resolved) return resolved;
        }
    } catch {
        // Use the legacy environment provider when saved provider storage is unavailable.
    }
    return resolveEnvProvider();
}

/** True when a generation key is configured OR a provider/ComfyUI is reachable. */
export function isGenEnabled(): boolean {
    if (resolveEnvProvider() !== null) return true;
    try {
        if (aiProviderRepository.all().some((provider) => provider.enabled && supportsCapability(provider.kind, 'image-generation'))) {
            return true;
        }
    } catch {
        // Provider store unavailable — ComfyUI is still checked at generate time.
    }
    return true;
}

/** Build a focused image prompt from scene keywords + narration. */
export function buildGenPrompt(
    keywords: string[],
    narration: string,
    orientation: string,
    identity?: VisualIdentityProfile | null,
): string {
    const kw = (keywords || []).filter(Boolean).slice(0, 6).join(', ');
    const aspect = orientation === 'landscape' ? '16:9 cinematic' : orientation === 'square' ? '1:1 square' : '9:16 vertical';
    const base = `A high-quality, original photo-realistic still illustrating: ${kw || narration || 'abstract concept'}. ${aspect} composition, no text, no watermark, suitable as a single video scene background.`;
    return composeIdentityPrompt(base, identity);
}

/** Try local ComfyUI first (free, offline, no API key). */
async function tryLocalGenImage(opts: GenImageOptions): Promise<string> {
    try {
        const { generateImage } = await import('./ai/providers/comfyui.js');
        return await generateImage({
            prompt: opts.prompt,
            outDir: opts.outDir,
            filename: opts.filename,
            orientation: opts.orientation,
            negativePrompt: identityNegativePrompt(opts.identity),
            seed: identitySeed(opts.identity),
        });
    } catch {
        return '';
    }
}

async function downloadToFile(url: string, dest: string, timeout: number, apiKey?: string): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const image = await fetch(url, { signal: controller.signal, headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} });
        if (!image.ok) return false;
        fs.writeFileSync(dest, Buffer.from(await image.arrayBuffer()));
        return true;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

async function persistImageResponse(json: any, dest: string, timeout: number, apiKey?: string): Promise<string> {
    const item = json?.data?.[0];
    if (!item) return '';
    if (item.b64_json) {
        fs.writeFileSync(dest, Buffer.from(item.b64_json, 'base64'));
    } else if (item.url) {
        if (!await downloadToFile(item.url, dest, timeout, apiKey)) return '';
    } else {
        return '';
    }
    return fs.existsSync(dest) && fs.statSync(dest).size > 0 ? dest : '';
}

/** Route to a vendor-specific adapter (Stability, FLUX, fal, Ideogram, …). */
async function generateViaCustom(provider: GenProvider, opts: GenImageOptions, dest: string, timeout: number): Promise<string> {
    const handler = resolveCustomHandler(provider.customKind ?? '', provider.customSpec);
    if (!handler) return '';
    const refs = await prepareReferenceImages(opts.identity, { max: 4 });
    const { width, height } = pixelSizeFor(opts.orientation);
    try {
        const output = await handler(
            { kind: provider.customKind ?? '', baseUrl: provider.baseUrl, apiKey: provider.apiKey, model: provider.model },
            {
                prompt: opts.prompt,
                negativePrompt: identityNegativePrompt(opts.identity),
                width,
                height,
                seed: identitySeed(opts.identity),
                referenceImages: refs,
                timeoutMs: timeout,
            },
        );
        if (!output) {
            logInfo(`[GEN-IMAGE] ${provider.name} adapter returned nothing — falling back to stock`);
            return '';
        }
        if ('bytes' in output) {
            fs.writeFileSync(dest, output.bytes);
        } else if (!await downloadToFile(output.url, dest, timeout)) {
            return '';
        }
        return fs.existsSync(dest) && fs.statSync(dest).size > 0 ? dest : '';
    } finally {
        disposePreparedReferences(refs);
    }
}

async function generateViaGenerations(provider: GenProvider, opts: GenImageOptions, dest: string, timeout: number): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/images/generations`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${provider.apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: provider.model, prompt: opts.prompt, n: 1, size: sizeFor(opts.orientation) }),
            signal: controller.signal,
        });
        if (!response.ok) {
            logInfo(`[GEN-IMAGE] provider ${provider.name} returned ${response.status} — falling back to stock`);
            return '';
        }
        return persistImageResponse(await response.json(), dest, timeout, provider.apiKey);
    } finally {
        clearTimeout(timer);
    }
}

async function generateViaEdits(provider: GenProvider, opts: GenImageOptions, dest: string, timeout: number): Promise<string> {
    const refs = await prepareReferenceImages(opts.identity, { max: 4 });
    if (refs.length === 0) return generateViaGenerations(provider, opts, dest, timeout);

    const form = new FormData();
    form.append('model', provider.model);
    form.append('prompt', opts.prompt);
    form.append('n', '1');
    form.append('size', sizeFor(opts.orientation));
    for (const ref of refs) {
        form.append('image[]', new Blob([fs.readFileSync(ref)]), path.basename(ref));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/images/edits`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${provider.apiKey}` },
            body: form,
            signal: controller.signal,
        });
        if (!response.ok) {
            logInfo(`[GEN-IMAGE] ${provider.name} edits returned ${response.status} — retrying text-to-image`);
            return generateViaGenerations(provider, opts, dest, timeout);
        }
        return persistImageResponse(await response.json(), dest, timeout, provider.apiKey);
    } finally {
        clearTimeout(timer);
        disposePreparedReferences(refs);
    }
}

/**
 * Generate one scene image. Returns the local path or '' when unavailable
 * (no key / offline / failure). Throws only when `strict` (tagged with provider
 * and operation for diagnostics).
 */
export async function generateSceneImage(opts: GenImageOptions): Promise<string> {
    if (isSafeDevelopmentMode()) {
        const message = '[GEN-IMAGE] Safe Development Mode is active; external/local model generation is disabled unless NODE_ENV=production.';
        if (opts.strict) throw tagProviderError(new Error(message), 'safe-development-mode', 'image-generation');
        logInfo(message);
        return '';
    }

    const local = await tryLocalGenImage(opts);
    if (local) return local;

    const provider = resolveGenProvider(opts.providerId);
    if (!provider) {
        if (opts.strict) {
            throw tagProviderError(
                new Error('No usable image provider: check the kind, the API key, and the image adapter spec.'),
                'none',
                'image-generation',
            );
        }
        return '';
    }

    fs.mkdirSync(opts.outDir, { recursive: true });
    const dest = path.join(opts.outDir, opts.filename);
    const timeout = Math.max(8000, Number(process.env.IMAGE_GEN_TIMEOUT_MS || 60000));
    try {
        if (provider.customKind) {
            const custom = await generateViaCustom(provider, opts, dest, timeout);
            if (custom) return custom;
            if (opts.strict) throw tagProviderError(new Error(`${provider.name} returned no image — check the base URL, the key and the adapter response path.`), provider.name, 'image-generation');
            return '';
        }
        const useReference = provider.supportsReference && identityReferenceImages(opts.identity).length > 0;
        const out = useReference
            ? await generateViaEdits(provider, opts, dest, timeout)
            : await generateViaGenerations(provider, opts, dest, timeout);
        if (out) return out;
        if (opts.strict) throw tagProviderError(new Error(`${provider.name} returned no image — check the base URL, the key and the adapter response path.`), provider.name, 'image-generation');
        return '';
    } catch (error) {
        if (opts.strict) throw tagProviderError(error, provider.name, 'image-generation');
        logInfo(`[GEN-IMAGE] generation failed, falling back to stock: ${(error as Error)?.message ?? error}`);
        return '';
    }
}
