/**
 * Generic, data-driven image adapter.
 *
 * Many vendors expose a bespoke (but simple) HTTP image API. Instead of coding
 * one adapter per vendor, a provider can describe its call with a small JSON
 * spec: method, path, headers, body template and where the image sits in the
 * response. Templates use `{{name}}` placeholders.
 *
 * Supported variables: prompt, negativePrompt, width, height, seed, model,
 * apiKey, baseUrl, kind, refDataUri, refBase64, refMime.
 */

import * as fs from 'fs';
import * as path from 'path';
import { logInfo } from '../../../shared/logging/runtime-logging.js';
import type { CustomImageHandler, ImageGenOutput } from './custom-image.js';

export type GenericAdapterRequest = {
    method?: 'POST' | 'PUT' | 'PATCH';
    /** Appended to the provider base URL, e.g. `/v1/images/generate`. */
    path: string;
    headers?: Record<string, string>;
    body?: unknown;
    bodyType?: 'json' | 'form';
};

export type GenericAdapterResponse = {
    /** Dot/bracket path to an image URL, e.g. `data[0].url`. */
    urlPath?: string;
    /** Dot/bracket path to a base64 image, e.g. `data[0].b64_json`. */
    b64Path?: string;
};

export type GenericAdapterReference = {
    mode: 'none' | 'dataUri' | 'base64';
    /** Field name used when `bodyType` is `form`. */
    field?: string;
};

export type GenericImageAdapterSpec = {
    request: GenericAdapterRequest;
    response?: GenericAdapterResponse;
    reference?: GenericAdapterReference;
};

const TEMPLATE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Replace `{{name}}` in a value. A whole-string placeholder keeps its type. */
export function renderTemplate(value: unknown, vars: Record<string, unknown>): unknown {
    if (typeof value === 'string') {
        const whole = value.match(/^\{\{\s*([a-zA-Z0-9_]+)\s*\}\}$/);
        if (whole) {
            const replacement = vars[whole[1]];
            return replacement === undefined || replacement === null ? '' : replacement;
        }
        return value.replace(TEMPLATE, (_match, name: string) => {
            const replacement = vars[name];
            return replacement === undefined || replacement === null ? '' : String(replacement);
        });
    }
    if (Array.isArray(value)) return value.map((item) => renderTemplate(item, vars));
    if (isPlainObject(value)) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renderTemplate(item, vars)]));
    }
    return value;
}

/** Read `data[0].url`-style paths without pulling in a JSONPath dependency. */
export function readPath(root: unknown, expression: string): unknown {
    if (!expression) return undefined;
    return expression.split('.').reduce<unknown>((current, segment) => {
        if (current === undefined || current === null) return undefined;
        const match = segment.match(/^([^[]*)((?:\[\d+\])*)$/);
        if (!match) return undefined;
        let value: any = current;
        if (match[1]) value = value[match[1]];
        for (const index of match[2].match(/\d+/g) ?? []) {
            value = value?.[Number(index)];
        }
        return value;
    }, root);
}

function trimBase(baseUrl: string): string {
    return baseUrl.trim().replace(/\/+$/, '');
}

function mimeFor(file: string): string {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    return 'image/png';
}

function templateVars(
    ctx: { kind: string; baseUrl: string; apiKey?: string; model: string },
    req: { prompt: string; negativePrompt?: string; width: number; height: number; seed?: number; referenceImages: string[] },
): Record<string, unknown> {
    const ref = req.referenceImages[0];
    return {
        kind: ctx.kind,
        baseUrl: ctx.baseUrl,
        apiKey: ctx.apiKey ?? '',
        model: ctx.model,
        prompt: req.prompt,
        negativePrompt: req.negativePrompt ?? '',
        width: req.width,
        height: req.height,
        seed: req.seed ?? '',
        refDataUri: ref ? `data:${mimeFor(ref)};base64,${fs.readFileSync(ref).toString('base64')}` : '',
        refBase64: ref ? fs.readFileSync(ref).toString('base64') : '',
        refMime: ref ? mimeFor(ref) : '',
    };
}

export function createGenericImageHandler(spec: GenericImageAdapterSpec): CustomImageHandler {
    return async (ctx, req) => {
        if (!spec?.request?.path) return null;
        const vars = templateVars(ctx, req);
        const url = `${trimBase(ctx.baseUrl)}${String(renderTemplate(spec.request.path, vars))}`;
        const headers = renderTemplate(spec.request.headers ?? {}, vars) as Record<string, string>;
        let body: BodyInit;
        if (spec.request.bodyType === 'form') {
            const form = new FormData();
            const fields = renderTemplate(spec.request.body ?? { prompt: '{{prompt}}' }, vars) as Record<string, unknown>;
            for (const [key, value] of Object.entries(fields)) {
                if (value === undefined || value === null || value === '') continue;
                form.append(key, typeof value === 'string' ? value : JSON.stringify(value));
            }
            const ref = req.referenceImages[0];
            if (ref && spec.reference && spec.reference.mode !== 'none' && spec.reference.field) {
                form.append(spec.reference.field, new Blob([fs.readFileSync(ref)], { type: mimeFor(ref) }), path.basename(ref));
            }
            body = form;
        } else {
            if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json';
            body = JSON.stringify(renderTemplate(spec.request.body ?? { prompt: '{{prompt}}' }, vars));
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.max(8000, req.timeoutMs));
        let response: Response;
        try {
            response = await fetch(url, { method: spec.request.method ?? 'POST', headers, body, signal: controller.signal });
        } catch (error) {
            logInfo(`[IMAGE-ADAPTER] ${ctx.kind} request failed: ${(error as Error)?.message ?? error}`);
            return null;
        } finally {
            clearTimeout(timer);
        }
        if (!response.ok) {
            logInfo(`[IMAGE-ADAPTER] ${ctx.kind} returned ${response.status}`);
            return null;
        }
        const contentType = response.headers.get('content-type') ?? '';
        if (contentType.startsWith('image/')) {
            return { bytes: Buffer.from(await response.arrayBuffer()) } satisfies ImageGenOutput;
        }
        const json = await response.json().catch(() => null);
        const base64 = spec.response?.b64Path ? readPath(json, spec.response.b64Path) : undefined;
        if (typeof base64 === 'string' && base64) {
            return { bytes: Buffer.from(base64, 'base64') } satisfies ImageGenOutput;
        }
        const imageUrl = spec.response?.urlPath ? readPath(json, spec.response.urlPath) : undefined;
        if (typeof imageUrl === 'string' && imageUrl) {
            return { url: imageUrl } satisfies ImageGenOutput;
        }
        logInfo(`[IMAGE-ADAPTER] ${ctx.kind} response did not contain an image (check response.urlPath/b64Path)`);
        return null;
    };
}

let envCache: Record<string, GenericImageAdapterSpec> | null = null;

/** Adapters declared through `IMAGE_ADAPTERS_JSON` (kind -> spec). */
export function envAdapterSpecs(): Record<string, GenericImageAdapterSpec> {
    if (envCache) return envCache;
    const raw = process.env.IMAGE_ADAPTERS_JSON;
    if (!raw) {
        envCache = {};
        return envCache;
    }
    try {
        const parsed = JSON.parse(raw);
        envCache = isPlainObject(parsed) ? (parsed as Record<string, GenericImageAdapterSpec>) : {};
        if (!isPlainObject(parsed)) logInfo('[IMAGE-ADAPTER] IMAGE_ADAPTERS_JSON must be an object');
    } catch (error) {
        logInfo(`[IMAGE-ADAPTER] IMAGE_ADAPTERS_JSON is invalid JSON: ${(error as Error)?.message ?? error}`);
        envCache = {};
    }
    return envCache;
}

/** Resolve a generic handler from an explicit provider spec or the env registry. */
export function genericAdapterFor(kind: string, explicit?: GenericImageAdapterSpec): CustomImageHandler | undefined {
    const key = kind.trim().toLowerCase();
    const spec = explicit ?? envAdapterSpecs()[key];
    return spec && spec.request ? createGenericImageHandler(spec) : undefined;
}

export function resetGenericAdapterCache(): void {
    envCache = null;
}
