/**
 * FreeLLMAPI image-capability discovery.
 *
 * FreeLLMAPI (and its forks) are OpenAI-compatible *routers*. They expose
 * /v1/models and /v1/chat/completions, but image generation is NOT implied: a
 * chat endpoint never proves image support. This module discovers, using only
 * free GET probes (no generation, no credits):
 *
 *   1. GET /v1/models            -> known model ids
 *   2. GET /v1/images/generations -> does an OpenAI Images endpoint exist?
 *
 * The image endpoint probe is deliberately a body-less GET. A generation needs
 * POST + prompt, so this cannot spend credits; the status code tells us whether
 * the route exists (405/400/401/403 => present, 404/501 => absent). A model id
 * that merely *looks* like an image model is only a candidate until the user
 * runs an explicit image test.
 */

import { redactSecrets } from './provider-adapters.js';

export type ImageEndpointState = 'supported' | 'unsupported' | 'unknown';

export type FreeLlmImageDiscovery = {
    baseUrl: string;
    reachable: boolean;
    models: string[];
    /** Models whose id hints at image generation (candidates, not proof). */
    imageModels: string[];
    imagesEndpoint: ImageEndpointState;
    probedUrl: string;
    reason?: string;
    checkedAt: string;
};

/** Model-id heuristic for "probably an image model". Never treated as proof. */
const IMAGE_MODEL_HINTS =
    /(image|img|dall[-_ ]?e|flux|stable[-_ ]?diffusion|sdxl|sd[-_]?\d|seedream|imagen|kolors|wanx|playground|recraft|ideogram|midjourney|leonardo|nano[-_]?banana|qwen[-_]?image|gpt[-_]?image|gemini[-_]?\d.*image)/i;

export function looksLikeImageModel(id: string): boolean {
    return IMAGE_MODEL_HINTS.test(id);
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

async function getWithTimeout(
    url: string,
    headers: Record<string, string>,
    timeoutMs: number,
    fetchImpl: typeof fetch,
): Promise<{ ok: boolean; status: number } | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(2000, timeoutMs));
    try {
        const response = await fetchImpl(url, { method: 'GET', headers, signal: controller.signal });
        // Drain the body so the socket is released; never inspect a generation payload.
        await response.text().catch(() => '');
        return { ok: response.ok, status: response.status };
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

    const modelsResponse = await getWithTimeout(`${root}/models`, headers, timeoutMs, fetchImpl);
    if (!modelsResponse || !modelsResponse.ok) {
        const status = modelsResponse ? `HTTP ${modelsResponse.status}` : 'unreachable';
        return {
            baseUrl: root,
            reachable: false,
            models: [],
            imageModels: [],
            imagesEndpoint: 'unknown',
            probedUrl,
            reason: redactSecrets(`Could not list models (${status}).`, [options.apiKey]),
            checkedAt,
        };
    }

    // We already validated reachability; fetch again to read the JSON body.
    let models: string[] = [];
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.max(2000, timeoutMs));
        const response = await fetchImpl(`${root}/models`, { method: 'GET', headers, signal: controller.signal });
        clearTimeout(timer);
        const json = await response.json().catch(() => null);
        if (Array.isArray(json?.data)) models = json.data.map((item: any) => String(item?.id || '')).filter(Boolean);
    } catch {
        models = [];
    }

    const probe = await getWithTimeout(probedUrl, headers, timeoutMs, fetchImpl);
    const imagesEndpoint = classifyImagesEndpoint(probe ? probe.status : null);
    const imageModels = models.filter(looksLikeImageModel);

    const reason =
        imagesEndpoint === 'unsupported'
            ? 'The router has no /images/generations route; image generation is not available through it.'
            : imagesEndpoint === 'unknown'
                ? 'Could not confirm the /images/generations route; run an explicit image test to verify.'
                : imageModels.length === 0
                    ? 'An images route exists but no image model id was detected; choose a model explicitly.'
                    : undefined;

    return {
        baseUrl: root,
        reachable: true,
        models,
        imageModels,
        imagesEndpoint,
        probedUrl,
        reason,
        checkedAt,
    };
}
