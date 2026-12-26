import test from 'node:test';
import assert from 'node:assert/strict';
import {
    apiRoot,
    classifyImagesEndpoint,
    discoverFreeLlmImageSupport,
} from './freellmapi-image.js';

type Call = { url: string; method: string; headers: Record<string, string> };

function fakeFetch(routes: Record<string, { status: number; body?: unknown }>) {
    const calls: Call[] = [];
    const impl = (async (input: any, init?: any) => {
        const url = String(input);
        calls.push({ url, method: String(init?.method ?? 'GET'), headers: { ...(init?.headers ?? {}) } });
        const route = Object.entries(routes).find(([suffix]) => url.endsWith(suffix));
        if (!route) throw new Error(`unexpected url ${url}`);
        const { status, body } = route[1];
        return new Response(body === undefined ? '' : JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        });
    }) as unknown as typeof fetch;
    return { impl, calls };
}

const MODELS = {
    object: 'list',
    data: [
        { id: 'gpt-4o' },
        { id: 'qwen2.5-vl-72b-instruct' },
        { id: 'flux-schnell' },
        { id: 'dall-e-3' },
        { id: 'text-embedding-3-large' },
    ],
};

test('discovers the images route and separates generators from vision models', async () => {
    const { impl, calls } = fakeFetch({
        '/v1/models': { status: 200, body: MODELS },
        '/v1/images/generations': { status: 405, body: {} },
    });
    const result = await discoverFreeLlmImageSupport({ baseUrl: 'http://127.0.0.1:3001/v1', apiKey: 'secret-key', fetchImpl: impl });

    assert.equal(result.reachable, true);
    assert.equal(result.imagesEndpoint, 'supported');
    assert.equal(result.autoModelAvailable, true);
    assert.deepEqual(result.imageModels, ['flux-schnell', 'dall-e-3']);
    assert.deepEqual(result.visionModels, ['qwen2.5-vl-72b-instruct']);
    assert.ok(result.models.includes('flux-schnell'), 'models list keeps the raw catalog');
    assert.equal(calls.length, 2, 'one models GET + one images probe, never a POST');
    assert.ok(calls.every((call) => call.method === 'GET'));
    assert.equal(calls[0].headers.Authorization, 'Bearer secret-key');
    assert.ok(!JSON.stringify(result).includes('secret-key'), 'never echoes the key');
});

test('a missing images route is reported as unsupported, not as a crash', async () => {
    const { impl } = fakeFetch({
        '/v1/models': { status: 200, body: { data: [{ id: 'gpt-4o' }] } },
        '/v1/images/generations': { status: 404, body: {} },
    });
    const result = await discoverFreeLlmImageSupport({ baseUrl: 'http://gw.local/v1', fetchImpl: impl });
    assert.equal(result.imagesEndpoint, 'unsupported');
    assert.equal(result.autoModelAvailable, false);
    assert.deepEqual(result.imageModels, []);
    assert.match(String(result.reason), /no \/images\/generations route/);
});

test('an unreachable router reports the real failure and never leaks the key', async () => {
    const impl = (async () => {
        throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const result = await discoverFreeLlmImageSupport({ baseUrl: 'http://127.0.0.1:3001', apiKey: 'sk-super-secret', fetchImpl: impl });
    assert.equal(result.reachable, false);
    assert.match(String(result.reason), /unreachable/);
    assert.ok(!JSON.stringify(result).includes('sk-super-secret'));
});

test('a 401 on /models is surfaced as HTTP 401', async () => {
    const { impl } = fakeFetch({ '/v1/models': { status: 401, body: { error: { message: 'bad key' } } } });
    const result = await discoverFreeLlmImageSupport({ baseUrl: 'http://gw.local/v1', apiKey: 'k', fetchImpl: impl });
    assert.equal(result.reachable, false);
    assert.match(String(result.reason), /HTTP 401/);
});

test('base urls normalise to the API root', () => {
    assert.equal(apiRoot('http://127.0.0.1:3001'), 'http://127.0.0.1:3001/v1');
    assert.equal(apiRoot('http://127.0.0.1:3001/v1/'), 'http://127.0.0.1:3001/v1');
    assert.equal(apiRoot('http://127.0.0.1:3001/v1/chat/completions'), 'http://127.0.0.1:3001/v1');
    assert.equal(apiRoot('http://127.0.0.1:3001/v1/images/generations'), 'http://127.0.0.1:3001/v1');
});

test('probe status classification matches the gateway behaviour', () => {
    assert.equal(classifyImagesEndpoint(405), 'supported');
    assert.equal(classifyImagesEndpoint(401), 'supported');
    assert.equal(classifyImagesEndpoint(404), 'unsupported');
    assert.equal(classifyImagesEndpoint(501), 'unsupported');
    assert.equal(classifyImagesEndpoint(null), 'unknown');
});
