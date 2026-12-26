import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { azureOpenAiImage, cloudflareImage, geminiImage } from './protocol-images.js';

const PNG_BYTES = Buffer.from('fake-png-bytes-for-tests');
const PNG_B64 = PNG_BYTES.toString('base64');

function ctx(baseUrl: string, apiKey: string, model: string) {
    return { kind: 'test', baseUrl, apiKey, model };
}

function req(overrides: Record<string, unknown> = {}) {
    return {
        prompt: 'a red apple on a wooden table',
        width: 1024,
        height: 1024,
        referenceImages: [] as string[],
        timeoutMs: 8000,
        ...overrides,
    };
}

test('gemini adapter calls generateContent (not chat) and decodes inline image bytes', async () => {
    const seen: Array<{ url: string; body: any }> = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init: RequestInit) => {
        seen.push({ url: String(input), body: JSON.parse(String(init.body)) });
        return Response.json({
            candidates: [{ content: { parts: [{ text: 'here' }, { inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }],
        });
    });
    try {
        const output = await geminiImage(ctx('https://generativelanguage.googleapis.com', 'gemini-key', 'gemini-2.0-flash-preview-image-generation'), req());
        assert.ok(output && 'bytes' in output, 'gemini must return image bytes');
        assert.equal('bytes' in output ? output.bytes.toString('utf8') : '', PNG_BYTES.toString('utf8'));
        const call = seen[0];
        assert.match(call.url, /:generateContent\?key=gemini-key$/);
        assert.doesNotMatch(call.url, /\/chat\/completions/);
        assert.deepEqual(call.body.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
    } finally {
        fetchMock.mock.restore();
    }
});

test('azure openai adapter uses the api-key header and images/generations path', async () => {
    let seenUrl = '';
    let seenHeaders: Record<string, string> = {};
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init: RequestInit) => {
        seenUrl = String(input);
        seenHeaders = init.headers as Record<string, string>;
        return Response.json({ data: [{ b64_json: PNG_B64 }] });
    });
    try {
        const output = await azureOpenAiImage(
            ctx('https://res.openai.azure.com/openai/deployments/dep', 'azure-key', 'gpt-image-1'),
            req(),
        );
        assert.ok(output && 'bytes' in output);
        assert.match(seenUrl, /\/images\/generations\?api-version=/);
        assert.equal(seenHeaders['api-key'], 'azure-key');
        assert.equal(seenHeaders.Authorization, undefined);
    } finally {
        fetchMock.mock.restore();
    }
});

test('cloudflare workers-ai adapter posts to {base}/{model} with a bearer token', async () => {
    let seenUrl = '';
    let seenAuth = '';
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init: RequestInit) => {
        seenUrl = String(input);
        seenAuth = (init.headers as Record<string, string>).Authorization;
        return Response.json({ success: true, result: { image: PNG_B64 } });
    });
    try {
        const base = 'https://api.cloudflare.com/client/v4/accounts/acc/ai/run';
        const model = '@cf/black-forest-labs/flux-1-schnell';
        const output = await cloudflareImage(ctx(base, 'cf-token', model), req());
        assert.ok(output && 'bytes' in output);
        assert.equal(seenUrl, `${base}/${model}`);
        assert.equal(seenAuth, 'Bearer cf-token');
    } finally {
        fetchMock.mock.restore();
    }
});

test('protocol adapters return null (never throw) on non-OK responses', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => new Response('nope', { status: 500 }));
    try {
        assert.equal(await geminiImage(ctx('https://generativelanguage.googleapis.com', 'k', 'm'), req()), null);
        assert.equal(await azureOpenAiImage(ctx('https://x.openai.azure.com/openai/deployments/d', 'k', 'm'), req()), null);
        assert.equal(await cloudflareImage(ctx('https://cf/x/ai/run', 'k', 'm'), req()), null);
    } finally {
        fetchMock.mock.restore();
    }
});
