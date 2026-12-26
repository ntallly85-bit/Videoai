/**
 * gen-video.ts — AI-GENERATED MOTION source (Feature 1 / text-to-video).
 *
 * Closes the LAST major visual gap vs Pixelle-Video / MoneyPrinterPlus, which
 * ship Text-to-Video (WAN / Kling / Seedream / Runway / Luma). AVS's `gen`
 * image path already covers stills; this adds an OPTIONAL `visualPreference:
 * 'video-gen'` that, when a keyed T2V endpoint is configured, generates a short
 * motion clip for the scene instead of fetching stock video.
 *
 * Identity-preserving rules (mirror gen-image.ts):
 *   - ZERO effect when no provider is set: `isVideoGenEnabled()` is false and
 *     every call returns '' so acquire.ts falls back to stock video
 *     (Pexels/Pixabay/free-video) + the offline placeholder.
 *   - Provider selection mirrors gen-image.ts: a SAVED provider with the
 *     `video-generation` capability (base URL + model + encrypted key) is used
 *     first; the legacy `VIDEO_GEN_*` env vars are only a fallback. No hard
 *     dependency, no new package.
 *   - Bounded (timeout) + failures return '' (never throw) unless `strict`.
 *
 * Endpoints supported (OpenAI-compatible / provider REST):
 *   - openai      -> POST {baseUrl}/videos/generations  (Sora-style, returns url/b64)
 *   - kling       -> Kling API (submit + poll) — best-effort, url result
 *   - seedream    -> Alibaba Wanx T2V (DashScope)
 *   - runway      -> Runway Gen-2/3 (url result)
 *   - luma        -> Luma Dream Machine (url result)
 * The generic path (openai-style immediate url/b64) is implemented robustly;
 * provider-specific polling is handled by a `pollUrl` helper that follows a
 * returned "task" status URL when present.
 */
import * as fs from 'fs';
import * as path from 'path';
import { logInfo } from '../shared/logging/runtime-logging.js';
import { isSafeDevelopmentMode, SAFE_DEVELOPMENT_MODE_HINT } from '../shared/runtime/safe-development-mode.js';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { protocolFor, requiresApiKey, supportsCapability } from './ai/provider-catalog.js';

export interface GenVideoOptions {
    prompt: string;
    outDir: string;
    filename: string;
    orientation: 'portrait' | 'landscape' | 'square';
    durationSec?: number;
    /** Optional saved provider id (must expose video-generation). */
    providerId?: string;
    /** Surface provider errors instead of silently falling back to stock. */
    strict?: boolean;
}

interface VideoGenProvider {
    name: string;
    baseUrl: string;
    apiKey?: string;
    model: string;
    protocol?: string;
    source: 'saved' | 'env';
}

const PRESETS: Record<string, { baseUrl: string; model: string; envKey: string }> = {
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'sora-2', envKey: 'OPENAI_API_KEY' },
    kling: { baseUrl: 'https://api.klingai.com/v1', model: 'kling-v1-6', envKey: 'KLING_API_KEY' },
    seedream: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'wanx2.1-t2v-turbo', envKey: 'DASHSCOPE_API_KEY' },
    runway: { baseUrl: 'https://api.dev.runwayml.com/v1', model: 'gen3a-turbo', envKey: 'RUNWAY_API_KEY' },
    luma: { baseUrl: 'https://api.lumalabs.ai/v1', model: 'ray-2', envKey: 'LUMA_API_KEY' },
};

/** Legacy env-only configuration (used only when no saved provider matches). */
function resolveEnvProvider(): VideoGenProvider | null {
    const chosen = (process.env.VIDEO_GEN_PROVIDER || 'openai').trim().toLowerCase();
    const preset = PRESETS[chosen] ?? PRESETS.openai;
    const key = process.env[preset.envKey] || process.env.VIDEO_GEN_API_KEY;
    if (!key) return null;
    return {
        name: chosen,
        baseUrl: process.env.VIDEO_GEN_BASE_URL || preset.baseUrl,
        apiKey: key,
        model: process.env.VIDEO_GEN_MODEL || preset.model,
        source: 'env',
    };
}

/**
 * Resolve a SAVED provider that can generate video, using its stored base URL,
 * model and encrypted key (exactly like gen-image resolves image providers).
 * OpenAI-compatible providers are preferred, then the default provider, then
 * the lowest priority number.
 */
function resolveSavedProvider(providerId?: string): VideoGenProvider | null {
    try {
        const candidates = providerId
            ? [aiProviderRepository.get(providerId)].filter(
                  (provider) => provider.enabled && supportsCapability(provider.kind, 'video-generation'),
              )
            : aiProviderRepository
                  .all()
                  .filter((provider) => provider.enabled && supportsCapability(provider.kind, 'video-generation'))
                  .sort((left, right) => {
                      const leftProto = protocolFor(left.kind) === 'openai' ? 0 : 1;
                      const rightProto = protocolFor(right.kind) === 'openai' ? 0 : 1;
                      return (
                          leftProto - rightProto ||
                          Number(right.isDefault) - Number(left.isDefault) ||
                          (left.priority ?? 999) - (right.priority ?? 999)
                      );
                  });
        for (const record of candidates) {
            let key: string | undefined;
            try {
                key = aiProviderRepository.secret(record.id);
            } catch {
                continue;
            }
            if (requiresApiKey(record.kind) && !key) continue;
            const baseUrl = (record.baseUrl || '').trim();
            const model = (record.model || '').trim();
            if (!baseUrl || !model) continue;
            return {
                name: record.name,
                baseUrl,
                apiKey: key,
                model,
                protocol: protocolFor(record.kind),
                source: 'saved',
            };
        }
    } catch {
        // Saved provider storage unavailable — fall through to env configuration.
    }
    return null;
}

function resolveVideoGenProvider(providerId?: string): VideoGenProvider | null {
    return resolveSavedProvider(providerId) ?? resolveEnvProvider();
}

/** Attach provider/operation context so failures are traceable without exposing keys. */
function tagProviderError(error: unknown, provider: string, operation: string): Error {
    const err = error instanceof Error ? error : new Error(String(error));
    const tagged = err as Error & { provider?: string; operation?: string };
    if (!tagged.provider) tagged.provider = provider;
    if (!tagged.operation) tagged.operation = operation;
    return tagged;
}

/** True when a saved provider OR a legacy VIDEO_GEN_* key is configured. */
export function isVideoGenEnabled(): boolean {
    return resolveVideoGenProvider() !== null;
}

/** Build a focused motion prompt from scene keywords + narration. */
export function buildVideoGenPrompt(keywords: string[], narration: string, orientation: string, durationSec: number): string {
    const kw = (keywords || []).filter(Boolean).slice(0, 6).join(', ');
    const aspect = orientation === 'landscape' ? '16:9' : orientation === 'square' ? '1:1' : '9:16';
    const base = `A short, original, cinematic motion clip illustrating: ${kw || narration || 'abstract concept'}. ${aspect} composition, smooth camera motion, no text, no watermark, loopable, ~${Math.max(3, Math.min(10, durationSec || 5))}s.`;
    return base.slice(0, 1000);
}

async function fetchWithTimeout(url: string, init: any, timeoutMs: number): Promise<Response> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: ctrl.signal });
    } finally {
        clearTimeout(t);
    }
}

/** Follow a returned task/status URL (provider async pattern) until it yields a video url. */
async function resolveAsyncUrl(maybeTask: any, provider: VideoGenProvider, timeoutMs: number): Promise<string | null> {
    // OpenAI-style immediate result: { data:[{url|b64_json}] }
    const immediate = maybeTask?.data?.[0]?.url || maybeTask?.data?.[0]?.b64_json || maybeTask?.url;
    if (immediate) return immediate;
    // Kling/Runway-style: { id, status, ... } or { task_id, works:[] } — poll a status url if present.
    const statusUrl = maybeTask?.status_url || maybeTask?.task_url || maybeTask?.data?.status_url;
    if (!statusUrl) return null;
    const deadline = Date.now() + Math.min(timeoutMs, 120000);
    let cursor = statusUrl;
    while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2500));
        try {
            const r = await fetchWithTimeout(cursor, {
                headers: { Authorization: `Bearer ${provider.apiKey}` },
            }, timeoutMs);
            if (!r.ok) return null;
            const j = await r.json();
            const done = j?.status === 'succeeded' || j?.data?.status === 'succeeded';
            const vid = j?.data?.video_url || j?.data?.video?.url || j?.video?.url || j?.output?.[0]?.url;
            if (done && vid) return vid;
            if (j?.status === 'failed') return null;
            cursor = j?.status_url || j?.task_url || cursor;
        } catch {
            return null;
        }
    }
    return null;
}

/**
 * Generate one scene motion clip. Returns the local .mp4 path or '' when
 * unavailable (no provider / offline / failure). Throws only when `strict`.
 */
export async function generateSceneVideo(opts: GenVideoOptions): Promise<string> {
    if (isSafeDevelopmentMode()) {
        logInfo(`[GEN-VIDEO] Safe Development Mode is active; generation is skipped. ${SAFE_DEVELOPMENT_MODE_HINT}`);
        return '';
    }

    const p = resolveVideoGenProvider(opts.providerId);
    if (!p) {
        if (opts.strict) {
            throw tagProviderError(
                new Error('No usable video provider: add one with the video-generation capability or set VIDEO_GEN_* env vars.'),
                'none',
                'video-generation',
            );
        }
        return '';
    }
    fs.mkdirSync(opts.outDir, { recursive: true });
    const dest = path.join(opts.outDir, opts.filename);
    const timeout = Math.max(15000, Number(process.env.VIDEO_GEN_TIMEOUT_MS || 120000));
    try {
        const submit = await fetchWithTimeout(`${p.baseUrl.replace(/\/$/, '')}/videos/generations`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${p.apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: p.model,
                prompt: opts.prompt,
                duration: Math.max(3, Math.min(10, opts.durationSec || 5)),
                aspect_ratio: opts.orientation === 'landscape' ? '16:9' : opts.orientation === 'square' ? '1:1' : '9:16',
                n: 1,
            }),
        }, timeout);
        if (!submit.ok) {
            logInfo(`⚠ [GEN-VIDEO] provider ${p.name} returned ${submit.status} — falling back to stock video`);
            if (opts.strict) {
                throw tagProviderError(new Error(`${p.name} returned HTTP ${submit.status}.`), p.name, 'video-generation');
            }
            return '';
        }
        const task = await submit.json();
        const videoRef = await resolveAsyncUrl(task, p, timeout);
        if (!videoRef) {
            if (opts.strict) {
                throw tagProviderError(new Error(`${p.name} returned no video result.`), p.name, 'video-generation');
            }
            return '';
        }
        if (videoRef.startsWith('data:') || videoRef.startsWith('b64:')) {
            const b64 = videoRef.replace(/^(data:video\/mp4;base64,|b64:)/, '');
            fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
        } else {
            const dl = await fetchWithTimeout(videoRef, {
                headers: { Authorization: `Bearer ${p.apiKey}` },
            }, timeout);
            if (!dl.ok) {
                if (opts.strict) {
                    throw tagProviderError(new Error(`${p.name} video download failed (HTTP ${dl.status}).`), p.name, 'video-generation');
                }
                return '';
            }
            fs.writeFileSync(dest, Buffer.from(await dl.arrayBuffer()));
        }
        const ok = fs.existsSync(dest) && fs.statSync(dest).size > 0;
        if (!ok && opts.strict) {
            throw tagProviderError(new Error(`${p.name} produced no usable video file.`), p.name, 'video-generation');
        }
        return ok ? dest : '';
    } catch (e) {
        if (opts.strict) throw tagProviderError(e, p.name, 'video-generation');
        logInfo(`⚠ [GEN-VIDEO] generation failed, falling back to stock: ${(e as Error)?.message ?? e}`);
        return '';
    }
}
