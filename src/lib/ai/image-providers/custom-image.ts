/**
 * Adaptors for image vendors that do NOT speak the OpenAI
 * `/images/generations` schema.
 *
 * Each handler takes a resolved provider (base URL, key, model) plus a request
 * (prompt, size, optional reference images) and returns raw bytes or a URL.
 * Handlers never throw: any failure returns null so the pipeline falls back to
 * stock media instead of breaking the run.
 */

import * as fs from 'fs';
import * as path from 'path';
import { genericAdapterFor, type GenericImageAdapterSpec } from './generic-http.js';
import { PROTOCOL_IMAGE_HANDLERS } from './protocol-images.js';

export type ImageGenContext = {
    kind: string;
    baseUrl: string;
    apiKey?: string;
    model: string;
};

export type ImageGenRequest = {
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    seed?: number;
    /** Absolute local paths of reference images (already existence-checked). */
    referenceImages: string[];
    timeoutMs: number;
};

export type ImageGenOutput = { bytes: Buffer } | { url: string };
export type CustomImageHandler = (ctx: ImageGenContext, req: ImageGenRequest) => Promise<ImageGenOutput | null>;

function trimBase(baseUrl: string): string {
    return baseUrl.trim().replace(/\/+$/, '');
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function mimeFor(file: string): string {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    return 'image/png';
}

function dataUri(file: string): string {
    return `data:${mimeFor(file)};base64,${fs.readFileSync(file).toString('base64')}`;
}

function aspectFor(width: number, height: number): string {
    if (width > height) return '16:9';
    if (height > width) return '9:16';
    return '1:1';
}

async function request(url: string, init: RequestInit, timeoutMs: number): Promise<Response | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(8000, timeoutMs));
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function requestJson(url: string, init: RequestInit, timeoutMs: number): Promise<any | null> {
    const response = await request(url, init, timeoutMs);
    if (!response || !response.ok) return null;
    try {
        return await response.json();
    } catch {
        return null;
    }
}

const TERMINAL_FAILURES = new Set(['Error', 'Content Moderated', 'Request Moderated', 'Task not found', 'FAILED', 'CANCELED']);

/** Poll a JSON endpoint until `read` returns a value or the budget expires. */
async function poll<T>(
    url: string,
    init: RequestInit,
    timeoutMs: number,
    read: (json: any) => T | null,
): Promise<T | null> {
    const deadline = Date.now() + Math.max(15000, timeoutMs);
    while (Date.now() < deadline) {
        await sleep(1500);
        const json = await requestJson(url, init, timeoutMs);
        if (!json) continue;
        const value = read(json);
        if (value) return value;
        if (typeof json.status === 'string' && TERMINAL_FAILURES.has(json.status)) return null;
    }
    return null;
}

const stability: CustomImageHandler = async (ctx, req) => {
    const form = new FormData();
    form.append('prompt', req.prompt);
    form.append('model', ctx.model || 'sd3.5-large');
    form.append('aspect_ratio', aspectFor(req.width, req.height));
    form.append('output_format', 'png');
    if (req.negativePrompt) form.append('negative_prompt', req.negativePrompt);
    if (typeof req.seed === 'number') form.append('seed', String(req.seed));
    if (req.referenceImages.length > 0) {
        const ref = req.referenceImages[0];
        form.append('image', new Blob([fs.readFileSync(ref)], { type: mimeFor(ref) }), path.basename(ref));
        form.append('strength', '0.65');
    }
    const response = await request(
        `${trimBase(ctx.baseUrl)}/v2beta/stable-image/generate/sd3`,
        { method: 'POST', headers: { Authorization: `Bearer ${ctx.apiKey ?? ''}`, Accept: 'image/*' }, body: form },
        req.timeoutMs,
    );
    if (!response || !response.ok) return null;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.startsWith('image/')) {
        return { bytes: Buffer.from(await response.arrayBuffer()) };
    }
    const json = await response.json().catch(() => null);
    const base64 = json?.image;
    return typeof base64 === 'string' ? { bytes: Buffer.from(base64, 'base64') } : null;
};

const bfl: CustomImageHandler = async (ctx, req) => {
    const headers = { 'Content-Type': 'application/json', 'x-key': ctx.apiKey ?? '' };
    const body: Record<string, unknown> = {
        prompt: req.prompt,
        width: req.width,
        height: req.height,
        prompt_upsampling: false,
        safety_tolerance: 2,
    };
    if (typeof req.seed === 'number') body.seed = req.seed;
    if (req.referenceImages.length > 0 && /kontext/i.test(ctx.model)) {
        body.input_image = fs.readFileSync(req.referenceImages[0]).toString('base64');
    }
    const created = await requestJson(
        `${trimBase(ctx.baseUrl)}/${ctx.model}`,
        { method: 'POST', headers, body: JSON.stringify(body) },
        req.timeoutMs,
    );
    const pollingUrl = created?.polling_url;
    if (typeof pollingUrl !== 'string') return null;
    const sample = await poll(pollingUrl, { headers }, req.timeoutMs, (json) =>
        json?.status === 'Ready' && typeof json?.result?.sample === 'string' ? json.result.sample : null,
    );
    return sample ? { url: sample } : null;
};

const fal: CustomImageHandler = async (ctx, req) => {
    const headers = { 'Content-Type': 'application/json', Authorization: `Key ${ctx.apiKey ?? ''}` };
    const body: Record<string, unknown> = {
        prompt: req.prompt,
        num_images: 1,
        image_size: { width: req.width, height: req.height },
    };
    if (typeof req.seed === 'number') body.seed = req.seed;
    if (req.referenceImages.length > 0) body.image_url = dataUri(req.referenceImages[0]);
    const created = await requestJson(
        `${trimBase(ctx.baseUrl)}/${ctx.model}`,
        { method: 'POST', headers, body: JSON.stringify(body) },
        req.timeoutMs,
    );
    const direct = created?.images?.[0]?.url;
    if (typeof direct === 'string') return { url: direct };
    const statusUrl = created?.status_url;
    const responseUrl = created?.response_url;
    if (typeof statusUrl !== 'string' || typeof responseUrl !== 'string') return null;
    const completed = await poll(statusUrl, { headers }, req.timeoutMs, (json) =>
        json?.status === 'COMPLETED' ? true : null,
    );
    if (!completed) return null;
    const result = await requestJson(responseUrl, { headers }, req.timeoutMs);
    const url = result?.images?.[0]?.url;
    return typeof url === 'string' ? { url } : null;
};

const ideogram: CustomImageHandler = async (ctx, req) => {
    const imageRequest: Record<string, unknown> = {
        prompt: req.prompt,
        model: ctx.model || 'ideogram-v2',
        aspect_ratio: aspectFor(req.width, req.height),
        magic_prompt_option: 'OFF',
    };
    if (req.negativePrompt) imageRequest.negative_prompt = req.negativePrompt;
    if (typeof req.seed === 'number') imageRequest.seed = req.seed;
    const json = await requestJson(
        `${trimBase(ctx.baseUrl)}/generate`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Api-Key': ctx.apiKey ?? '' },
            body: JSON.stringify({ image_request: imageRequest }),
        },
        req.timeoutMs,
    );
    const item = json?.data?.[0];
    if (typeof item?.url === 'string') return { url: item.url };
    if (typeof item?.b64_json === 'string') return { bytes: Buffer.from(item.b64_json, 'base64') };
    return null;
};

const leonardo: CustomImageHandler = async (ctx, req) => {
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.apiKey ?? ''}` };
    const created = await requestJson(
        `${trimBase(ctx.baseUrl)}/generations`,
        {
            method: 'POST',
            headers,
            body: JSON.stringify({
                prompt: req.prompt,
                modelId: ctx.model,
                width: req.width,
                height: req.height,
                num_images: 1,
                ...(req.negativePrompt ? { negative_prompt: req.negativePrompt } : {}),
                ...(typeof req.seed === 'number' ? { seed: req.seed } : {}),
            }),
        },
        req.timeoutMs,
    );
    const generationId = created?.sdGenerationJob?.generationId;
    if (generationId === undefined || generationId === null) return null;
    const url = await poll(
        `${trimBase(ctx.baseUrl)}/generations/${encodeURIComponent(String(generationId))}`,
        { headers },
        req.timeoutMs,
        (json) => {
            const job = json?.generationsByPk;
            if (job?.status !== 'COMPLETE') return null;
            const image = job?.generated_images?.[0]?.url;
            return typeof image === 'string' ? image : null;
        },
    );
    return url ? { url } : null;
};

const replicate: CustomImageHandler = async (ctx, req) => {
    const input: Record<string, unknown> = { prompt: req.prompt };
    if (typeof req.seed === 'number') input.seed = req.seed;
    if (req.negativePrompt) input.negative_prompt = req.negativePrompt;
    if (req.referenceImages.length > 0) input.image = dataUri(req.referenceImages[0]);
    const json = await requestJson(
        `${trimBase(ctx.baseUrl)}/models/${ctx.model}/predictions`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${ctx.apiKey ?? ''}`,
                Prefer: 'wait',
            },
            body: JSON.stringify({ input }),
        },
        req.timeoutMs,
    );
    const output = json?.output;
    if (typeof output === 'string') return { url: output };
    if (Array.isArray(output) && typeof output[0] === 'string') return { url: output[0] };
    return null;
};

const HANDLERS: Record<string, CustomImageHandler> = {
    stability: stability,
    bfl: bfl,
    flux: bfl,
    'flux-pro': bfl,
    kontext: bfl,
    'black-forest-labs': bfl,
    fal: fal,
    ideogram: ideogram,
    leonardo: leonardo,
    replicate: replicate,
    // Non-OpenAI protocols that the catalog advertises as image-capable.
    ...PROTOCOL_IMAGE_HANDLERS,
};

const REFERENCE_CAPABLE = new Set([
    'stability', 'bfl', 'flux', 'flux-pro', 'kontext', 'black-forest-labs', 'fal', 'replicate',
    'gemini', 'google',
]);

export function customImageHandler(kind: string): CustomImageHandler | undefined {
    return HANDLERS[kind.trim().toLowerCase()];
}

/**
 * Built-in adapter first, then a provider-supplied spec, then the
 * `IMAGE_ADAPTERS_JSON` registry. This is what lets a brand-new vendor work
 * with zero code.
 */
export function resolveCustomHandler(kind: string, explicit?: GenericImageAdapterSpec): CustomImageHandler | undefined {
    return customImageHandler(kind) ?? genericAdapterFor(kind, explicit);
}

export function customImageSupportsReference(kind: string, spec?: GenericImageAdapterSpec): boolean {
    if (spec?.reference && spec.reference.mode !== 'none') return true;
    return REFERENCE_CAPABLE.has(kind.trim().toLowerCase());
}

export function customImageKinds(): string[] {
    return Object.keys(HANDLERS);
}

export type { GenericImageAdapterSpec };
