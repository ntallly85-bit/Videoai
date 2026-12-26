/**
 * FreeLLMAPI image-capability discovery.
 *
 * FreeLLMAPI (and its forks) are OpenAI-compatible *routers*. They expose
 * /v1/models and /v1/chat/completions, and recent versions also serve
 * `POST /v1/images/generations` through a separate media catalog (see
 * server/src/routes/proxy.ts in tashfeenahmed/freellmapi). Image generation is
 * still not implied by a working chat endpoint, so this module discovers it
 * with free GET probes only (no generation, no credits):
 *
 *   1. GET /v1/models             -> chat/vision model ids (never generators)
 *   2. GET /v1/images/generations -> does an OpenAI Images route exist?
 *
 * The images probe is a body-less GET: a real generation needs POST + prompt,
 * so it cannot spend credits. The status code tells us whether the route exists
 * (405/400/401/403/200 => present, 404/501 => absent).
 *
 * The gateway accepts `model: "auto"` (or no model) on the images route and
 * picks any enabled image provider, which is why a present route is enough to
 * treat the router as an image *candidate* even when /v1/models lists no image
 * ids. Only an explicit image test (or a successful generation) proves it.
 */

import { classifyModelId, imageModelIds } from '../../lib/ai/image-models.js';
import { redactSecrets } from './provider-adapters.js';

export type ImageEndpointState = 'supported' | 'unsupported' | 'unknown';

export type FreeLlmImageDiscovery = {
    baseUrl: string;
    reachable: boolean;
    models: string[];
    /** Models whose id names an image generator (candidates, not proof). */
    imageModels: string[];
    /** Vision models that were deliberately not treated as image generators. */
    visionModels: string[];
    imagesEndpoint: ImageEndpointState;
    /** The route accepts `model: "auto"`, so no concrete id is required. */
    autoModelAvailable: boolean;
    probedUrl: string;
    reason?: string;
    checkedAt: string;
};

/** Model-id heuristic for "probably an image model". Never treated as proof. */
export function looksLikeImageModel(id: string): boolean {
    return classifyModelId(id) === 'image-generation';
}

/** Normalize a router base URL to its API root (…/v1). */
export function apiRoot(baseUrl: string): string {
    let base = baseUrl.trim().replace(/\/+$/, '');
    base = base.replace(/\/chat\/completions$/i, '').replace(/\/images\/generations$/i, '');
    if (!/\/v\d+$/i.test(base)) base = `${base}/v1`;
    return base;
}

function authHeader(apiKey?: string): Record<string, string> {
    return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

async function getJson(
    url: string,
    headers: Record<string, string>,
    timeoutMs: number,
    fetchImpl: typeof fetch,
): Promise<{ status: number; ok: boolean; json: any } | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(2000, timeoutMs));
    try {
        const response = await fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
        const text = await response.text().catch(() => '');
        let json: any = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            json = null;
        }
        return { status: response.status, ok: response.ok, json };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function probeStatus(
    url: string,
    headers: Record<string, string>,
    timeoutMs: number,
    fetchImpl: typeof fetch,
): Promise<number | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(2000, timeoutMs));
    try {
        const response = await fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
        // Drain the body so the socket is released; never inspect a generation payload.
        await response.text().catch(() => '');
        return response.status;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/** Interpret a probe status: does an images endpoint appear to exist? */
export function classifyImagesEndpoint(status: number | null): ImageEndpointState {
    if (status === null) return 'unknown';
    if (status === 404 || status === 501) return 'unsupported';
    if (status === 405 || status === 400 || status === 401 || status === 403 || status === 411 || status === 415 || status === 422 || status === 200 || status === 204) {
        return 'supported';
    }
    return 'unknown';
}

export async function discoverFreeLlmImageSupport(options: {
    baseUrl: string;
    apiKey?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
}): Promise<FreeLlmImageDiscovery> {
    const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    const timeoutMs = options.timeoutMs ?? 15000;
    const root = apiRoot(options.baseUrl);
    const headers = authHeader(options.apiKey);
    const probedUrl = `${root}/images/generations`;
    const checkedAt = new Date().toISOString();

    const modelsResponse = await getJson(`${root}/models`, headers, timeoutMs, fetchImpl);
    if (!modelsResponse || !modelsResponse.ok) {
        const status = modelsResponse ? `HTTP ${modelsResponse.status}` : 'unreachable';
        return {
            baseUrl: root,
            reachable: false,
            models: [],
            imageModels: [],
            visionModels: [],
            imagesEndpoint: 'unknown',
            autoModelAvailable: false,
            probedUrl,
            reason: redactSecrets(`Could not list models (${status}).`, [options.apiKey]),
            checkedAt,
        };
    }

    const rawModels: unknown[] = Array.isArray(modelsResponse.json?.data) ? modelsResponse.json.data : [];
    const models = rawModels
        .map((item: any) => String(item?.id ?? '').trim())
        .filter(Boolean);
    const imageModels = imageModelIds(models);
    const visionModels = models.filter((id) => classifyModelId(id) === 'vision');

    const status = await probeStatus(probedUrl, headers, timeoutMs, fetchImpl);
    const imagesEndpoint = classifyImagesEndpoint(status);
    const autoModelAvailable = imagesEndpoint === 'supported';

    const reason =
        imagesEndpoint === 'unsupported'
            ? 'The router has no /images/generations route; image generation is not available through it.'
            : imagesEndpoint === 'unknown'
                ? 'Could not confirm the /images/generations route; run an explicit image test to verify.'
                : imageModels.length === 0
                    ? 'The images route exists; it accepts model "auto" and routes to any enabled image provider.'
                    : undefined;

    return {
        baseUrl: root,
        reachable: true,
        models,
        imageModels,
        visionModels,
        imagesEndpoint,
        autoModelAvailable,
        probedUrl,
        reason,
        checkedAt,
    };
}
