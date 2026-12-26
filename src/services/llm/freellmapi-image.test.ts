import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
    apiRoot,
    classifyImagesEndpoint,
    discoverFreeLlmImageSupport,
    looksLikeImageModel,
} from './freellmapi-image.js';

type Scenario = { models: string[]; modelsStatus?: number; imagesStatus: number };
type Seen = { url: string; method: string };

function withFetch(scenario: Scenario, run: (seen: Seen[]) => Promise<void>) {
    const seen: Seen[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init?: RequestInit) => {
        const url = String(input);
        seen.push({ url, method: String(init?.method || 'GET') });
        if (url.endsWith('/models')) {
            const status = scenario.modelsStatus ?? 200;
            if (status !== 200) return new Response(JSON.stringify({ error: 'unauthorized' }), { status });
            return Response.json({ data: scenario.models.map((id) => ({ id })) });
        }
        if (url.includes('/images/generations')) {
            return new Response('', { status: scenario.imagesStatus });
        }
        return new Response('', { status: 404 });
    });
    return run(seen).finally(() => fetchMock.mock.restore());
}

test('apiRoot normalizes to /v1 and strips chat/images suffixes', () => {
    assert.equal(apiRoot('http://127.0.0.1:3002'), 'http://127.0.0.1:3002/v1');
    assert.equal(apiRoot('http://h/v1'), 'http://h/v1');
    assert.equal(apiRoot('http://h/v1/chat/completions'), 'http://h/v1');
    assert.equal(apiRoot('http://h/v1/images/generations/'), 'http://h/v1');
});

test('classifyImagesEndpoint distinguishes present vs absent routes', () => {
    assert.equal(classifyImagesEndpoint(405), 'supported');
    assert.equal(classifyImagesEndpoint(401), 'supported');
    assert.equal(classifyImagesEndpoint(400), 'supported');
    assert.equal(classifyImagesEndpoint(404), 'unsupported');
    assert.equal(classifyImagesEndpoint(501), 'unsupported');
    assert.equal(classifyImagesEndpoint(null), 'unknown');
    assert.equal(classifyImagesEndpoint(503), 'unknown');
});

test('image model detection is a candidate heuristic', () => {
    for (const id of ['flux-schnell', 'dall-e-3', 'stable-diffusion-xl', 'seedream-3', 'imagen-3', 'nano-banana']) {
        assert.equal(looksLikeImageModel(id), true, id);
    }
    for (const id of ['gpt-4o', 'llama-3.1-70b', 'auto', 'deepseek-r1']) {
        assert.equal(looksLikeImageModel(id), false, id);
    }
});

test('discovery lists models, probes images via GET only, and detects image models', async () => {
    await withFetch({ models: ['gpt-4o', 'flux-schnell', 'seedream-3'], imagesStatus: 405 }, async (seen) => {
        const result = await discoverFreeLlmImageSupport({ baseUrl: 'http://127.0.0.1:3002', apiKey: 'k' });
        assert.equal(result.reachable, true);
        assert.equal(result.imagesEndpoint, 'supported');
        assert.deepEqual(result.imageModels, ['flux-schnell', 'seedream-3']);
        assert.equal(result.probedUrl, 'http://127.0.0.1:3002/v1/images/generations');
        // Only free GET probes: never a POST (which could generate / spend credits).
        assert.ok(seen.every((call) => call.method === 'GET'), 'discovery must never POST');
        assert.ok(seen.some((call) => call.url.endsWith('/images/generations')));
        assert.ok(!seen.some((call) => call.url.includes('/chat/completions')), 'must not assume chat == images');
    });
});

test('discovery marks the images route unsupported when it is absent (404)', async () => {
    await withFetch({ models: ['gpt-4o'], imagesStatus: 404 }, async () => {
        const result = await discoverFreeLlmImageSupport({ baseUrl: 'http://router', apiKey: 'k' });
        assert.equal(result.reachable, true);
        assert.equal(result.imagesEndpoint, 'unsupported');
        assert.deepEqual(result.imageModels, []);
        assert.match(String(result.reason), /no \/images\/generations route/i);
    });
});

test('discovery fails safely and never leaks the API key when models are rejected', async () => {
    await withFetch({ models: ['x'], modelsStatus: 401, imagesStatus: 405 }, async () => {
        const result = await discoverFreeLlmImageSupport({ baseUrl: 'http://router', apiKey: 'super-secret-key-xyz' });
        assert.equal(result.reachable, false);
        assert.equal(result.imagesEndpoint, 'unknown');
        assert.ok(!JSON.stringify(result).includes('super-secret-key-xyz'), 'reason must not leak the key');
    });
});
