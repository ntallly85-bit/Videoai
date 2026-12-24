import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
    customImageHandler,
    customImageKinds,
    customImageSupportsReference,
    type ImageGenRequest,
} from './custom-image.js';

type FetchCall = { url: string; init: any };

function mockFetch(responder: (call: FetchCall) => Response | Promise<Response>): { calls: FetchCall[]; restore: () => void } {
    const real = (globalThis as any).fetch;
    const calls: FetchCall[] = [];
    (globalThis as any).fetch = async (url: any, init: any) => {
        const call = { url: String(url), init };
        calls.push(call);
        return responder(call);
    };
    return { calls, restore: () => { (globalThis as any).fetch = real; } };
}

function request(overrides: Partial<ImageGenRequest> = {}): ImageGenRequest {
    return {
        prompt: 'a lighthouse at dusk',
        width: 768,
        height: 1344,
        timeoutMs: 8000,
        referenceImages: [],
        ...overrides,
    };
}

const ctx = (kind: string, baseUrl: string, model: string) => ({ kind, baseUrl, apiKey: 'secret', model });

test('registry exposes adapters and reference support', () => {
    const kinds = customImageKinds();
    for (const kind of ['stability', 'bfl', 'flux', 'fal', 'ideogram', 'leonardo', 'replicate']) {
        assert.ok(kinds.includes(kind), `${kind} adapter missing`);
    }
    assert.equal(customImageHandler('STABILITY') !== undefined, true);
    assert.equal(customImageHandler('unknown-vendor'), undefined);
    assert.equal(customImageSupportsReference('stability'), true);
    assert.equal(customImageSupportsReference('ideogram'), false);
});

test('stability sends a multipart request and returns raw image bytes', async () => {
    const mock = mockFetch(() => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/png' } }));
    try {
        const output = await customImageHandler('stability')!(
            ctx('stability', 'https://api.stability.ai/', 'sd3.5-large'),
            request({ negativePrompt: 'blurry', seed: 7 }),
        );
        assert.ok(output && 'bytes' in output);
        assert.deepEqual([...output.bytes], [1, 2, 3]);
        assert.equal(mock.calls[0].url, 'https://api.stability.ai/v2beta/stable-image/generate/sd3');
        assert.equal(mock.calls[0].init.headers.Authorization, 'Bearer secret');
        const form = mock.calls[0].init.body as FormData;
        assert.ok(form instanceof FormData);
        assert.equal(form.get('prompt'), 'a lighthouse at dusk');
        assert.equal(form.get('model'), 'sd3.5-large');
        assert.equal(form.get('aspect_ratio'), '9:16');
        assert.equal(form.get('negative_prompt'), 'blurry');
        assert.equal(form.get('seed'), '7');
    } finally {
        mock.restore();
    }
});

test('stability accepts a JSON base64 response too', async () => {
    const mock = mockFetch(() => new Response(JSON.stringify({ image: Buffer.from('XYZ').toString('base64') }), { status: 200, headers: { 'content-type': 'application/json' } }));
    try {
        const output = await customImageHandler('stability')!(ctx('stability', 'https://api.stability.ai', 'sd3.5-large'), request());
        assert.ok(output && 'bytes' in output);
        assert.equal(output.bytes.toString(), 'XYZ');
    } finally {
        mock.restore();
    }
});

test('bfl polls the returned polling_url until the sample is ready', async () => {
    const mock = mockFetch((call) => {
        if (call.url.endsWith('/flux-pro-1.1')) {
            return new Response(JSON.stringify({ polling_url: 'https://poll.local/job/1' }), { status: 200 });
        }
        return new Response(JSON.stringify({ status: 'Ready', result: { sample: 'https://img.local/a.png' } }), { status: 200 });
    });
    try {
        const output = await customImageHandler('flux')!(ctx('flux', 'https://api.bfl.ai/v1', 'flux-pro-1.1'), request({ seed: 3 }));
        assert.deepEqual(output, { url: 'https://img.local/a.png' });
        assert.equal(mock.calls[0].url, 'https://api.bfl.ai/v1/flux-pro-1.1');
        assert.equal(mock.calls[0].init.headers['x-key'], 'secret');
        const body = JSON.parse(mock.calls[0].init.body);
        assert.equal(body.width, 768);
        assert.equal(body.height, 1344);
        assert.equal(body.seed, 3);
        assert.equal(mock.calls[1].url, 'https://poll.local/job/1');
    } finally {
        mock.restore();
    }
});

test('fal returns a synchronous result without polling', async () => {
    const mock = mockFetch(() => new Response(JSON.stringify({ images: [{ url: 'https://fal.local/x.png' }] }), { status: 200 }));
    try {
        const output = await customImageHandler('fal')!(ctx('fal', 'https://fal.run', 'fal-ai/flux/dev'), request());
        assert.deepEqual(output, { url: 'https://fal.local/x.png' });
        assert.equal(mock.calls[0].url, 'https://fal.run/fal-ai/flux/dev');
        assert.equal(mock.calls[0].init.headers.Authorization, 'Key secret');
    } finally {
        mock.restore();
    }
});

test('fal follows the queue status_url when the API is asynchronous', async () => {
    const mock = mockFetch((call) => {
        if (call.url === 'https://queue.fal.run/fal-ai/flux/dev') {
            return new Response(JSON.stringify({ status_url: 'https://queue.fal.run/status/1', response_url: 'https://queue.fal.run/result/1' }), { status: 200 });
        }
        if (call.url.endsWith('/status/1')) {
            return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 });
        }
        return new Response(JSON.stringify({ images: [{ url: 'https://fal.local/q.png' }] }), { status: 200 });
    });
    try {
        const output = await customImageHandler('fal')!(ctx('fal', 'https://queue.fal.run', 'fal-ai/flux/dev'), request());
        assert.deepEqual(output, { url: 'https://fal.local/q.png' });
        assert.equal(mock.calls.length, 3);
    } finally {
        mock.restore();
    }
});

test('ideogram uses the Api-Key header and returns the image url', async () => {
    const mock = mockFetch(() => new Response(JSON.stringify({ data: [{ url: 'https://ideogram.local/i.png' }] }), { status: 200 }));
    try {
        const output = await customImageHandler('ideogram')!(ctx('ideogram', 'https://api.ideogram.ai', 'ideogram-v2'), request({ width: 1344, height: 768 }));
        assert.deepEqual(output, { url: 'https://ideogram.local/i.png' });
        assert.equal(mock.calls[0].url, 'https://api.ideogram.ai/generate');
        assert.equal(mock.calls[0].init.headers['Api-Key'], 'secret');
        assert.equal(JSON.parse(mock.calls[0].init.body).image_request.aspect_ratio, '16:9');
    } finally {
        mock.restore();
    }
});

test('leonardo polls the generation until it is complete', async () => {
    const mock = mockFetch((call) => {
        if (call.url.endsWith('/generations')) {
            return new Response(JSON.stringify({ sdGenerationJob: { generationId: 'gen-1' } }), { status: 200 });
        }
        return new Response(JSON.stringify({ generationsByPk: { status: 'COMPLETE', generated_images: [{ url: 'https://leo.local/l.png' }] } }), { status: 200 });
    });
    try {
        const output = await customImageHandler('leonardo')!(ctx('leonardo', 'https://cloud.leonardo.ai/api/rest/v1', 'leonardo-phoenix'), request());
        assert.deepEqual(output, { url: 'https://leo.local/l.png' });
        assert.equal(mock.calls[1].url, 'https://cloud.leonardo.ai/api/rest/v1/generations/gen-1');
        assert.equal(mock.calls[1].init.headers.Authorization, 'Bearer secret');
    } finally {
        mock.restore();
    }
});

test('replicate posts to the model predictions endpoint and unwraps output', async () => {
    const mock = mockFetch(() => new Response(JSON.stringify({ output: ['https://replicate.local/r.png'] }), { status: 200 }));
    try {
        const output = await customImageHandler('replicate')!(ctx('replicate', 'https://api.replicate.com/v1', 'black-forest-labs/flux-schnell'), request());
        assert.deepEqual(output, { url: 'https://replicate.local/r.png' });
        assert.equal(mock.calls[0].url, 'https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions');
        assert.equal(mock.calls[0].init.headers.Prefer, 'wait');
    } finally {
        mock.restore();
    }
});

test('reference images are forwarded as base64 for reference-capable vendors', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-ref-'));
    const ref = path.join(dir, 'face.png');
    fs.writeFileSync(ref, 'PNGDATA');
    const mock = mockFetch(() => new Response(JSON.stringify({ images: [{ url: 'https://fal.local/ref.png' }] }), { status: 200 }));
    try {
        const output = await customImageHandler('fal')!(ctx('fal', 'https://fal.run', 'fal-ai/flux/dev'), request({ referenceImages: [ref] }));
        assert.deepEqual(output, { url: 'https://fal.local/ref.png' });
        const body = JSON.parse(mock.calls[0].init.body);
        assert.equal(body.image_url, `data:image/png;base64,${Buffer.from('PNGDATA').toString('base64')}`);
    } finally {
        mock.restore();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('HTTP failures return null instead of throwing', async () => {
    const mock = mockFetch(() => new Response('nope', { status: 401 }));
    try {
        for (const kind of ['stability', 'bfl', 'fal', 'ideogram', 'leonardo', 'replicate']) {
            const output = await customImageHandler(kind)!(
                ctx(kind, 'https://api.example.com', kind === 'stability' ? 'sd3.5-large' : 'model'),
                request(),
            );
            assert.equal(output, null, `${kind} should swallow HTTP errors`);
        }
    } finally {
        mock.restore();
    }
});
