import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
    createGenericImageHandler,
    envAdapterSpecs,
    genericAdapterFor,
    readPath,
    renderTemplate,
    resetGenericAdapterCache,
    type GenericImageAdapterSpec,
} from './generic-http.js';
import { resolveCustomHandler } from './custom-image.js';

type Call = { url: string; init: any };

function mockFetch(responder: (call: Call) => Response | Promise<Response>): { calls: Call[]; restore: () => void } {
    const real = (globalThis as any).fetch;
    const calls: Call[] = [];
    (globalThis as any).fetch = async (url: any, init: any) => {
        const call = { url: String(url), init };
        calls.push(call);
        return responder(call);
    };
    return { calls, restore: () => { (globalThis as any).fetch = real; } };
}

const ctx = { kind: 'my-vendor', baseUrl: 'https://api.my-vendor.com/', apiKey: 'k-123', model: 'img-1' };
const req = { prompt: 'a red fox', negativePrompt: 'blurry', width: 768, height: 1344, seed: 9, timeoutMs: 8000, referenceImages: [] };

test('renderTemplate keeps whole-value types and replaces embedded placeholders', () => {
    const vars = { prompt: 'fox', width: 768, apiKey: 'secret' };
    assert.deepEqual(renderTemplate({ w: '{{width}}', p: 'draw {{prompt}} now', k: '{{apiKey}}' }, vars), {
        w: 768,
        p: 'draw fox now',
        k: 'secret',
    });
    assert.deepEqual(renderTemplate(['{{prompt}}', 5], vars), ['fox', 5]);
    assert.equal(renderTemplate('{{missing}}', vars), '');
});

test('readPath handles dot and bracket paths', () => {
    const json = { data: [{ url: 'https://x/y.png' }], output: ['a', 'b'], nested: { deep: { b64: 'ZZ' } } };
    assert.equal(readPath(json, 'data[0].url'), 'https://x/y.png');
    assert.equal(readPath(json, 'output[1]'), 'b');
    assert.equal(readPath(json, 'nested.deep.b64'), 'ZZ');
    assert.equal(readPath(json, 'data[3].url'), undefined);
    assert.equal(readPath(json, 'missing.path'), undefined);
});

test('generic adapter builds a JSON request and reads the image url', async () => {
    const spec: GenericImageAdapterSpec = {
        request: {
            path: '/v1/images',
            headers: { Authorization: 'Bearer {{apiKey}}', 'X-Model': '{{model}}' },
            body: { prompt: '{{prompt}}', size: '{{width}}x{{height}}', seed: '{{seed}}' },
        },
        response: { urlPath: 'data[0].url' },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ data: [{ url: 'https://cdn/x.png' }] }), { status: 200 }));
    try {
        const output = await createGenericImageHandler(spec)(ctx, req);
        assert.deepEqual(output, { url: 'https://cdn/x.png' });
        assert.equal(mock.calls[0].url, 'https://api.my-vendor.com/v1/images');
        assert.equal(mock.calls[0].init.method, 'POST');
        assert.equal(mock.calls[0].init.headers.Authorization, 'Bearer k-123');
        assert.equal(mock.calls[0].init.headers['X-Model'], 'img-1');
        assert.equal(mock.calls[0].init.headers['Content-Type'], 'application/json');
        assert.deepEqual(JSON.parse(mock.calls[0].init.body), { prompt: 'a red fox', size: '768x1344', seed: 9 });
    } finally {
        mock.restore();
    }
});

test('generic adapter supports base64 responses', async () => {
    const spec: GenericImageAdapterSpec = { request: { path: '/gen', body: { prompt: '{{prompt}}' } }, response: { b64Path: 'result.b64' } };
    const mock = mockFetch(() => new Response(JSON.stringify({ result: { b64: Buffer.from('BIN').toString('base64') } }), { status: 200 }));
    try {
        const output = await createGenericImageHandler(spec)(ctx, req);
        assert.ok(output && 'bytes' in output);
        assert.equal(output.bytes.toString(), 'BIN');
    } finally {
        mock.restore();
    }
});

test('generic adapter sends multipart form data with a reference image', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-generic-'));
    const ref = path.join(dir, 'face.png');
    fs.writeFileSync(ref, 'PNGDATA');
    const spec: GenericImageAdapterSpec = {
        request: { path: '/v1/edit', bodyType: 'form', body: { prompt: '{{prompt}}', model: '{{model}}' } },
        response: { urlPath: 'image.url' },
        reference: { mode: 'dataUri', field: 'image' },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ image: { url: 'https://cdn/e.png' } }), { status: 200 }));
    try {
        const output = await createGenericImageHandler(spec)(ctx, { ...req, referenceImages: [ref] });
        assert.deepEqual(output, { url: 'https://cdn/e.png' });
        const form = mock.calls[0].init.body as FormData;
        assert.ok(form instanceof FormData);
        assert.equal(form.get('prompt'), 'a red fox');
        assert.equal(form.get('model'), 'img-1');
        assert.ok(form.get('image') instanceof Blob);
    } finally {
        mock.restore();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('generic adapter accepts a raw image response', async () => {
    const spec: GenericImageAdapterSpec = { request: { path: '/raw' } };
    const mock = mockFetch(() => new Response(new Uint8Array([9, 8, 7]), { status: 200, headers: { 'content-type': 'image/png' } }));
    try {
        const output = await createGenericImageHandler(spec)(ctx, req);
        assert.ok(output && 'bytes' in output);
        assert.deepEqual([...output.bytes], [9, 8, 7]);
    } finally {
        mock.restore();
    }
});

test('generic adapter returns null on HTTP errors and unusable payloads', async () => {
    const spec: GenericImageAdapterSpec = { request: { path: '/x' }, response: { urlPath: 'data[0].url' } };
    const failing = mockFetch(() => new Response('nope', { status: 500 }));
    try {
        assert.equal(await createGenericImageHandler(spec)(ctx, req), null);
    } finally {
        failing.restore();
    }
    const empty = mockFetch(() => new Response(JSON.stringify({ data: [] }), { status: 200 }));
    try {
        assert.equal(await createGenericImageHandler(spec)(ctx, req), null);
    } finally {
        empty.restore();
    }
});

test('IMAGE_ADAPTERS_JSON registers a vendor without code', async () => {
    const previous = process.env.IMAGE_ADAPTERS_JSON;
    process.env.IMAGE_ADAPTERS_JSON = JSON.stringify({
        'brand-new-vendor': {
            request: { path: '/v2/generate', headers: { Authorization: 'Bearer {{apiKey}}' }, body: { text: '{{prompt}}' } },
            response: { urlPath: 'images[0]' },
        },
    });
    resetGenericAdapterCache();
    const mock = mockFetch(() => new Response(JSON.stringify({ images: ['https://cdn/n.png'] }), { status: 200 }));
    try {
        assert.deepEqual(Object.keys(envAdapterSpecs()), ['brand-new-vendor']);
        const handler = resolveCustomHandler('brand-new-vendor');
        assert.ok(handler, 'env adapter should resolve');
        const output = await handler!({ ...ctx, kind: 'brand-new-vendor' }, req);
        assert.deepEqual(output, { url: 'https://cdn/n.png' });
        assert.equal(mock.calls[0].url, 'https://api.my-vendor.com/v2/generate');
        assert.equal(mock.calls[0].init.headers.Authorization, 'Bearer k-123');
    } finally {
        mock.restore();
        if (previous === undefined) delete process.env.IMAGE_ADAPTERS_JSON;
        else process.env.IMAGE_ADAPTERS_JSON = previous;
        resetGenericAdapterCache();
    }
});

test('an explicit provider spec wins over the env registry', async () => {
    const spec: GenericImageAdapterSpec = { request: { path: '/explicit' }, response: { urlPath: 'url' } };
    const mock = mockFetch(() => new Response(JSON.stringify({ url: 'https://cdn/e.png' }), { status: 200 }));
    try {
        const handler = genericAdapterFor('whatever', spec);
        assert.ok(handler);
        const output = await handler!({ ...ctx, kind: 'whatever' }, req);
        assert.deepEqual(output, { url: 'https://cdn/e.png' });
        assert.equal(mock.calls[0].url, 'https://api.my-vendor.com/explicit');
    } finally {
        mock.restore();
    }
});

test('unknown vendors without a spec resolve to nothing', () => {
    resetGenericAdapterCache();
    assert.equal(resolveCustomHandler('totally-unknown-vendor'), undefined);
});
