/**
 * Image adapters for non-OpenAI wire protocols that the catalog already marks
 * as image-generation capable. Without these, `gen-image` silently rejected the
 * provider and fell back to stock while the catalog claimed support.
 *
 * Each handler mirrors the OpenAI Images JSON shape via {bytes}|{url} and never
 * throws (returns null on any failure) so the pipeline degrades gracefully.
 *
 *   gemini       -> generateContent({responseModalities:['TEXT','IMAGE']})
 *   azure-openai -> /images/generations?api-version=… with the `api-key` header
 *   cloudflare   -> Workers AI `POST {base}/{model}` (result.image base64)
 */

import * as fs from 'fs';
import * as path from 'path';
import type { CustomImageHandler, ImageGenOutput } from './custom-image.js';

function trimBase(baseUrl: string): string {
    return baseUrl.trim().replace(/\/+$/, '');
}

function mimeFor(file: string): string {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    return 'image/png';
}

/** OpenAI/DALL·E-compatible size tokens for orientation. */
function sizeString(width: number, height: number): string {
    if (width > height) return '1536x1024';
    if (height > width) return '1024x1536';
    return '1024x1024';
}

async function requestJson(url: string, init: RequestInit, timeoutMs: number): Promise<any | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(8000, timeoutMs));
    try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        if (!response.ok) return null;
        return await response.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function bytesFromBase64(value: unknown): ImageGenOutput | null {
    if (typeof value !== 'string' || !value) return null;
    const base64 = value.startsWith('data:') ? value.slice(value.indexOf(',') + 1) : value;
    try {
        const bytes = Buffer.from(base64, 'base64');
        return bytes.length > 0 ? { bytes } : null;
    } catch {
        return null;
    }
}

export const geminiImage: CustomImageHandler = async (ctx, req) => {
    const base = trimBase(ctx.baseUrl);
    const apiRoot = /\/v1beta$/i.test(base)
        ? base
        : base.includes('generativelanguage.googleapis.com')
            ? `${base}/v1beta`
            : 'https://generativelanguage.googleapis.com/v1beta';
    const model = ctx.model || 'gemini-2.0-flash-preview-image-generation';
    const key = ctx.apiKey ?? '';
    const url = `${apiRoot}/models/${encodeURIComponent(model)}:generateContent${key ? `?key=${encodeURIComponent(key)}` : ''}`;

    const parts: Array<Record<string, unknown>> = [{ text: req.prompt }];
    for (const ref of req.referenceImages.slice(0, 3)) {
        parts.push({ inlineData: { mimeType: mimeFor(ref), data: fs.readFileSync(ref).toString('base64') } });
    }
    const json = await requestJson(
        url,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
            }),
        },
        req.timeoutMs,
    );
    const candidateParts = json?.candidates?.[0]?.content?.parts;
    if (Array.isArray(candidateParts)) {
        for (const part of candidateParts) {
            const output = bytesFromBase64(part?.inlineData?.data ?? part?.inline_data?.data);
            if (output) return output;
        }
    }
    return null;
};

export const azureOpenAiImage: CustomImageHandler = async (ctx, req) => {
    const base = trimBase(ctx.baseUrl);
    const version = process.env.AZURE_OPENAI_IMAGE_API_VERSION || process.env.AZURE_OPENAI_API_VERSION || '2024-08-01-preview';
    const url = base.endsWith('/images/generations')
        ? `${base}?api-version=${encodeURIComponent(version)}`
        : `${base}/images/generations?api-version=${encodeURIComponent(version)}`;
    const json = await requestJson(
        url,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'api-key': ctx.apiKey ?? '' },
            body: JSON.stringify({ prompt: req.prompt, n: 1, size: sizeString(req.width, req.height) }),
        },
        req.timeoutMs,
    );
    const item = json?.data?.[0];
    const inline = bytesFromBase64(item?.b64_json);
    if (inline) return inline;
    if (typeof item?.url === 'string') return { url: item.url };
    return null;
};

export const cloudflareImage: CustomImageHandler = async (ctx, req) => {
    const base = trimBase(ctx.baseUrl);
    const model = ctx.model || '@cf/black-forest-labs/flux-1-schnell';
    const body: Record<string, unknown> = { prompt: req.prompt };
    if (req.negativePrompt) body.negative_prompt = req.negativePrompt;
    if (typeof req.seed === 'number') body.seed = req.seed;
    const json = await requestJson(
        `${base}/${model}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.apiKey ?? ''}` },
            body: JSON.stringify(body),
        },
        req.timeoutMs,
    );
    return bytesFromBase64(json?.result?.image);
};

/** Map a resolved protocol (or its aliases) to a bespoke image handler. */
export const PROTOCOL_IMAGE_HANDLERS: Record<string, CustomImageHandler> = {
    gemini: geminiImage,
    google: geminiImage,
    'azure-openai': azureOpenAiImage,
    azure: azureOpenAiImage,
    cloudflare: cloudflareImage,
    'workers-ai': cloudflareImage,
};

export function protocolImageHandler(protocol: string): CustomImageHandler | undefined {
    return PROTOCOL_IMAGE_HANDLERS[protocol.trim().toLowerCase()];
}
