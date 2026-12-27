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
import { isSafeDevelopmentMode, SAFE_DEVELOPMENT_MODE_HINT } from '../shared/runtime/safe-development-mode.js';
import {
    aiProviderRepository,
    type AiProviderRecord,
} from '../infrastructure/persistence/ai-provider-repository.js';
import {
    protocolFor,
    requiresApiKey,
    supportsCapability,
    type ProviderProtocol,
} from './ai/provider-catalog.js';
import {
    ImageProvidersService,
    imageProvidersService,
    effectiveImageModel,
    FREELLM_KINDS,
    type UnifiedImageProvider,
} from '../services/image-providers.service.js';
import { redactSecrets } from '../services/llm/provider-adapters.js';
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
    /** Saved provider id, used to record health and cooldowns. */
    providerId?: string;
    /** FreeLLMAPI-style router: `model: "auto"` routes to its own image pool. */
    router?: boolean;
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

/** Max provider attempts per scene; the chain is ordered and each entry tried once. */
function maxAttempts(): number {
    const raw = Number(process.env.IMAGE_GEN_MAX_ATTEMPTS ?? 4);
    return Math.min(8, Math.max(1, Number.isFinite(raw) ? Math.round(raw) : 4));
}

/** Paid fallback is on by default; these env flags can restrict it to local providers. */
function allowPaidFallback(): boolean {
    if (process.env.IMAGE_DISABLE_PAID_FALLBACK === 'true') return false;
    if (process.env.IMAGE_ALLOW_PAID_FALLBACK === 'false') return false;
    return true;
}

/** Build a generator from a saved record, gated by the unified capability verdict. */
function genProviderFromRecord(
    record: AiProviderRecord,
    row: Pick<UnifiedImageProvider, 'supportsImageGeneration' | 'effectiveModel'>,
): GenProvider | null {
    if (!record.enabled) return null;

    let key: string | undefined;
    try {
        key = aiProviderRepository.secret(record.id);
    } catch {
        return null;
    }
    if (requiresApiKey(record.kind) && !key) return null;

    const protocol = protocolFor(record.kind);
    const spec = record.imageAdapter;
    const customHandler = resolveCustomHandler(record.kind, spec);
    if (!customHandler && !row.supportsImageGeneration) return null;
    if (customHandler) {
        return {
            name: record.name,
            baseUrl: record.baseUrl,
            apiKey: key,
            model: row.effectiveModel || record.model,
            protocol: 'custom',
            supportsReference: customImageSupportsReference(record.kind, spec),
            providerId: record.id,
            customKind: record.kind,
            customSpec: spec,
        };
    }
    if (protocol !== 'openai') {
        logInfo(`[GEN-IMAGE] provider ${record.name} uses the "${protocol}" protocol; only OpenAI-compatible and adapted vendors are supported here`);
        return null;
    }
    return {
        name: record.name,
        baseUrl: record.baseUrl,
        apiKey: key,
        model: row.effectiveModel || record.model,
        protocol,
        supportsReference: supportsCapability(record.kind, 'image-reference') && !FREELLM_KINDS.has(record.kind),
        providerId: record.id,
        router: FREELLM_KINDS.has(record.kind),
    };
}

function explicitGenProvider(id: string): GenProvider | null {
    try {
        const record = aiProviderRepository.get(id);
        const supports = Boolean(resolveCustomHandler(record.kind, record.imageAdapter))
            || supportsCapability(record.kind, 'image-generation');
        return genProviderFromRecord(record, {
            supportsImageGeneration: supports,
            effectiveModel: effectiveImageModel(record),
        });
    } catch {
        return null;
    }
}

function resolveCandidateProviders(explicitId?: string): {
    providers: GenProvider[];
    reasons: { id: string; reason: string }[];
} {
    const reasons: { id: string; reason: string }[] = [];
    const providers: GenProvider[] = [];
    const seen = new Set<string>();

    let ordered: UnifiedImageProvider[] = [];
    let skipped: { id: string; reason: string }[] = [];
    try {
        const ranked = new ImageProvidersService(aiProviderRepository).rank({
            allowPaidFallback: allowPaidFallback(),
            maxCandidates: 20,
        });
        ordered = ranked.ordered;
        skipped = ranked.skipped;
    } catch {
        // Provider store unavailable — fall back to the env provider below.
    }
    reasons.push(...skipped);

    // A stale/unknown imageProviderId must never block generation: it is simply
    // moved to the front when usable and ignored (with its reason) otherwise.
    if (explicitId) {
        const index = ordered.findIndex((row) => row.id === explicitId || row.providerId === explicitId);
        if (index > 0) {
            const [chosen] = ordered.splice(index, 1);
            ordered.unshift(chosen);
        } else if (index < 0) {
            // Ranking drops cooling/failed/undeclared records; an explicitly
            // requested id is still honoured so a manual choice never silently
            // disappears from the chain.
            const direct = explicitGenProvider(explicitId);
            if (direct) {
                providers.push(direct);
                seen.add(explicitId);
            } else {
                const reason = skipped.find((item) => item.id === explicitId)?.reason ?? 'unknown-or-removed';
                reasons.push({ id: explicitId, reason });
                logInfo(`[GEN-IMAGE] requested provider ${explicitId} is not usable (${reason}); continuing with the fallback chain`);
            }
        }
    }

    for (const row of ordered.slice(0, maxAttempts())) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        let record: AiProviderRecord | undefined;
        try {
            record = aiProviderRepository.get(row.id);
        } catch {
            reasons.push({ id: row.id, reason: 'not-found' });
            continue;
        }
        const resolved = genProviderFromRecord(record, row);
        if (resolved) providers.push(resolved);
        else reasons.push({ id: row.id, reason: 'unusable' });
    }

    if (providers.length === 0 && !explicitId) {
        const env = resolveEnvProvider();
        if (env) providers.push(env);
    }
    return { providers, reasons };
}

async function generateWithProvider(provider: GenProvider, opts: GenImageOptions, dest: string, timeout: number): Promise<string> {
    if (provider.customKind) return generateViaCustom(provider, opts, dest, timeout);
    const useReference = provider.supportsReference && identityReferenceImages(opts.identity).length > 0;
    return useReference
        ? generateViaEdits(provider, opts, dest, timeout)
        : generateViaGenerations(provider, opts, dest, timeout);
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

const IMAGE_SIGNATURES: { ext: string; test: (b: Buffer) => boolean }[] = [
    { ext: 'png', test: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
    { ext: 'jpg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
    { ext: 'gif', test: (b) => b.length > 3 && b.subarray(0, 3).toString('latin1') === 'GIF' },
    { ext: 'webp', test: (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];

function hasImageSignature(bytes: Buffer): boolean {
    return IMAGE_SIGNATURES.some((entry) => entry.test(bytes));
}

/** File extension of a real image payload, or null when it is not one. */
export function imageExtensionFor(bytes: Buffer): string | null {
    return IMAGE_SIGNATURES.find((entry) => entry.test(bytes))?.ext ?? null;
}

/** Sniff real image bytes: an HTML error page or JSON body is not a still. */
export function looksLikeImageBuffer(bytes: Buffer): boolean {
    return Boolean(bytes) && bytes.length >= 64 && hasImageSignature(bytes);
}

/** True when `file` exists and holds a real, non-trivial image. */
export function isUsableImageFile(file: string): boolean {
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile() || stat.size < 64) return false;
        const fd = fs.openSync(file, 'r');
        try {
            const head = Buffer.alloc(16);
            fs.readSync(fd, head, 0, 16, 0);
            return hasImageSignature(head);
        } finally {
            fs.closeSync(fd);
        }
    } catch {
        return false;
    }
}

/** Write bytes atomically so a failed attempt never leaves a half image behind. */
function writeImageAtomically(dest: string, bytes: Buffer): boolean {
    if (!looksLikeImageBuffer(bytes)) return false;
    const tmp = `${dest}.part-${process.pid}-${Date.now()}`;
    try {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(tmp, bytes);
        fs.renameSync(tmp, dest);
        return true;
    } catch {
        try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
        return false;
    }
}

/** Decode a `data:image/...;base64,...` URI, or return null. */
function decodeDataUri(value: string): Buffer | null {
    const match = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(value.trim());
    if (!match) return null;
    try {
        return Buffer.from(match[1], 'base64');
    } catch {
        return null;
    }
}

async function downloadToFile(url: string, dest: string, timeout: number, apiKey?: string): Promise<boolean> {
    const inline = decodeDataUri(url);
    if (inline) return writeImageAtomically(dest, inline);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const image = await fetch(url, { signal: controller.signal, headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} });
        if (!image.ok) return false;
        return writeImageAtomically(dest, Buffer.from(await image.arrayBuffer()));
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Persist the first image of an OpenAI Images response. Handles `b64_json`
 * (plain or data-URI), `url` (http(s) or data:), and top-level variants, and
 * refuses anything whose bytes are not a real image.
 */
async function persistImageResponse(json: any, dest: string, timeout: number, apiKey?: string): Promise<string> {
    const item = Array.isArray(json?.data) ? json.data[0] : json?.data && typeof json.data === 'object' ? json.data : undefined;
    const b64 = item?.b64_json ?? item?.b64 ?? json?.b64_json;
    const url = item?.url ?? json?.url;
    if (typeof b64 === 'string' && b64.trim()) {
        const inline = decodeDataUri(b64);
        const bytes = inline ?? Buffer.from(b64, 'base64');
        if (writeImageAtomically(dest, bytes)) return dest;
    }
    if (typeof url === 'string' && url.trim()) {
        if (await downloadToFile(url, dest, timeout, apiKey)) return dest;
    }
    return '';
}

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
            if (!writeImageAtomically(dest, output.bytes)) {
                throw new Error('the adapter returned bytes that are not a recognised image (PNG/JPEG/WEBP/GIF)');
            }
        } else if (!await downloadToFile(output.url, dest, timeout)) {
            throw new Error('the image URL returned by the adapter could not be downloaded as an image');
        }
        return isUsableImageFile(dest) ? dest : '';
    } finally {
        disposePreparedReferences(refs);
    }
}

/** Read a short, redacted reason from a failed images response. */
async function errorDetail(response: Response, apiKey?: string): Promise<string> {
    const text = await response.text().catch(() => '');
    let message = '';
    try {
        const json = JSON.parse(text);
        message = String(json?.error?.message ?? json?.message ?? '');
    } catch {
        message = text;
    }
    const clean = redactSecrets(message, apiKey ? [apiKey] : []).replace(/\s+/g, ' ').trim().slice(0, 200);
    return clean ? `: ${clean}` : '';
}

/** Explain an images response that carried no usable image. */
function describeEmptyImageResponse(json: any): string {
    if (!json || typeof json !== 'object') {
        return 'the response was not JSON (an HTML error page or a proxy response?)';
    }
    const item = Array.isArray(json.data) ? json.data[0] : json.data;
    const b64 = item?.b64_json ?? item?.b64 ?? json.b64_json;
    const url = item?.url ?? json.url;
    if (b64) return 'the base64 payload was not a real image (the model may not be an image generator)';
    if (url) return 'the image URL in the response did not return a usable image';
    const keys = Object.keys(json).slice(0, 6).join(', ');
    return `the response had no image field (expected data[0].b64_json or data[0].url); keys: ${keys || 'none'}`;
}

async function postImageGeneration(provider: GenProvider, opts: GenImageOptions, dest: string, timeout: number, body: Record<string, unknown>): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/images/generations`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${provider.apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
        if (!response.ok) {
            const error = new Error(`HTTP ${response.status}${await errorDetail(response, provider.apiKey)}`) as Error & { status?: number };
            error.status = response.status;
            throw error;
        }
        const json = await response.json().catch(() => null);
        const saved = await persistImageResponse(json, dest, timeout, provider.apiKey);
        if (!saved) throw new Error(describeEmptyImageResponse(json));
        return saved;
    } finally {
        clearTimeout(timer);
    }
}

async function generateViaGenerations(provider: GenProvider, opts: GenImageOptions, dest: string, timeout: number): Promise<string> {
    const base: Record<string, unknown> = { model: provider.model, prompt: opts.prompt, n: 1, size: sizeFor(opts.orientation) };
    if (!provider.router) return postImageGeneration(provider, opts, dest, timeout, base);

    // FreeLLMAPI routes through its own media catalog; b64 avoids a second
    // download, and a 400 (adapter without response_format) retries plainly.
    try {
        return await postImageGeneration(provider, opts, dest, timeout, { ...base, response_format: 'b64_json' });
    } catch (error) {
        if ((error as { status?: number }).status !== 400) throw error;
        return postImageGeneration(provider, opts, dest, timeout, base);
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
        const json = await response.json().catch(() => null);
        const saved = await persistImageResponse(json, dest, timeout, provider.apiKey);
        if (!saved) throw new Error(describeEmptyImageResponse(json));
        return saved;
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
        const message = `[GEN-IMAGE] Safe Development Mode is active; generation is skipped. ${SAFE_DEVELOPMENT_MODE_HINT}`;
        if (opts.strict) throw tagProviderError(new Error(message), 'safe-development-mode', 'image-generation');
        logInfo(message);
        return '';
    }

    const dest = path.join(opts.outDir, opts.filename);
    // Resume: a valid still from an earlier attempt is reused, never re-billed.
    if (isUsableImageFile(dest)) {
        logInfo(`[GEN-IMAGE] reusing existing scene image ${opts.filename}`);
        return dest;
    }

    const local = await tryLocalGenImage(opts);
    if (local) return local;

    // Free (GET-only) discovery of router image support, cached per provider so
    // it runs once per TTL rather than once per scene.
    try {
        await imageProvidersService.refreshRouters(opts.providerId ? { ids: [opts.providerId] } : {});
    } catch {
        // Discovery is best-effort; cached state still drives selection.
    }

    const { providers, reasons } = resolveCandidateProviders(opts.providerId);
    const timeout = Math.max(8000, Number(process.env.IMAGE_GEN_TIMEOUT_MS || 60000));
    if (providers.length === 0) {
        const detail = reasons.length ? ` (${reasons.map((r) => `${r.id}:${r.reason}`).join(', ')})` : '';
        const message = 'No usable image provider: add an image-capable provider (OpenAI-compatible or a configured adapter) or run ComfyUI locally.' + detail;
        if (opts.strict) throw tagProviderError(new Error(message), 'none', 'image-generation');
        logInfo(message);
        return '';
    }

    fs.mkdirSync(opts.outDir, { recursive: true });
    const failures: string[] = [];
    for (const provider of providers) {
        try {
            const out = await generateWithProvider(provider, opts, dest, timeout);
            if (out && isUsableImageFile(out)) {
                if (provider.providerId) {
                    try {
                        aiProviderRepository.recordSuccess(provider.providerId, { model: provider.model, latencyMs: 0 });
                        if (provider.router) imageProvidersService.markImageVerified(provider.providerId);
                    } catch {
                        // Health bookkeeping must never fail a successful scene.
                    }
                }
                return out;
            }
            failures.push(`${provider.name}: the adapter produced no usable image file`);
        } catch (error) {
            const failed = tagProviderError(error, provider.name, 'image-generation');
            const message = redactSecrets(failed.message, provider.apiKey ? [provider.apiKey] : []);
            failures.push(`${provider.name}: ${message}`);
            logInfo(`[GEN-IMAGE] provider ${provider.name} failed; trying the next candidate`);
            if (provider.providerId) {
                try {
                    aiProviderRepository.recordFailure(provider.providerId, message);
                    const status = (failed as { status?: number }).status;
                    if (status === 429 || (status !== undefined && status >= 500 && status < 600)) {
                        const cooldown = Math.max(1000, Number(process.env.IMAGE_PROVIDER_COOLDOWN_MS || 120000));
                        aiProviderRepository.excludeFor(provider.providerId, cooldown);
                    }
                } catch {
                    // Bookkeeping is best-effort.
                }
            }
            try { fs.rmSync(dest, { force: true }); } catch { /* best effort */ }
        }
    }

    const message = `No usable image provider produced an image. ${failures.join(' | ')}`;
    if (opts.strict) throw tagProviderError(new Error(message), providers[0]?.name ?? 'none', 'image-generation');
    logInfo(`[GEN-IMAGE] ${message}`);
    return '';
}
