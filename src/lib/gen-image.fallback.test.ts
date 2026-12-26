import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { generateSceneImage } from './gen-image.js';

process.env.NODE_ENV = 'production';

type Row = Record<string, unknown>;

function row(over: Row): Row {
    return {
        enabled: true, isDefault: false, priority: 5, credentials: [], models: [],
        status: 'healthy', hasApiKey: true, createdAt: '', updatedAt: '', ...over,
    };
}

function mockRepo(list: Row[], secrets: Record<string, string>) {
    return [
        mock.method(aiProviderRepository, 'all', () => list as any),
        mock.method(aiProviderRepository, 'get', (id: string) => list.find((p) => p.id === id) as any),
        mock.method(aiProviderRepository, 'secret', (id: string) => secrets[id] ?? ''),
        mock.method(aiProviderRepository, 'find', (id: string) => list.find((p) => p.id === id) as any),
        mock.method(aiProviderRepository, 'recordSuccess', () => undefined),
        mock.method(aiProviderRepository, 'recordFailure', () => undefined),
        mock.method(aiProviderRepository, 'excludeFor', () => ({}) as any),
        mock.method(aiProviderRepository, 'update', () => ({}) as any),
    ];
}

function imageResponse() {
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(120, 1)]).toString('base64') }] }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
    });
}

test('a chat-only FreeLLMAPI gateway is never used to generate images', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const list = [
        row({ id: 'gw', name: 'FreeLLMAPI', kind: 'freellmapi', isDefault: true, priority: 1, baseUrl: 'http://gw.invalid/v1', model: 'auto' }),
        row({ id: 'img', name: 'OpenAI Image', kind: 'openai', priority: 2, baseUrl: 'http://img.invalid/v1', model: 'gpt-image-1' }),
    ];
    const mocks = mockRepo(list, { gw: 'k-gw', img: 'k-img' });
    const urls: string[] = [];
    const imagePosts: string[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
        const url = String(input);
        urls.push(url);
        if (String(init?.method ?? 'GET') === 'POST') imagePosts.push(url);
        if (url.includes('img.invalid')) return imageResponse();
        // Free discovery probes may reach the router; image generation must not.
        throw new Error(`no network for this test: ${url}`);
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square' });
        assert.equal(out, path.join(root, 'scene.png'));
        assert.ok(fs.existsSync(out));
        assert.ok(imagePosts.length > 0 && imagePosts.every((url) => !url.includes('gw.invalid')), imagePosts.join(','));
        assert.ok(!urls.some((url) => url.includes('gw.invalid') && url.endsWith('/images/generations') && imagePosts.includes(url)));
    } finally {
        fetchMock.mock.restore();
        mocks.forEach((m) => m.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('falls back to the next image provider when the first one fails and paid fallback is allowed', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const previousFallback = process.env.IMAGE_ALLOW_PAID_FALLBACK;
    process.env.IMAGE_ALLOW_PAID_FALLBACK = 'true';
    const list = [
        row({ id: 'broken', name: 'Broken', kind: 'openai', isDefault: true, priority: 1, baseUrl: 'http://broken.invalid/v1', model: 'm' }),
        row({ id: 'good', name: 'Good', kind: 'openai', priority: 2, baseUrl: 'http://good.invalid/v1', model: 'm' }),
    ];
    const mocks = mockRepo(list, { broken: 'k1', good: 'k2' });
    const urls: string[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('good.invalid')) return imageResponse();
        return new Response('nope', { status: 500 });
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square' });
        assert.equal(out, path.join(root, 'scene.png'));
        assert.ok(urls.some((url) => url.includes('broken.invalid')));
        assert.ok(urls.some((url) => url.includes('good.invalid')));
    } finally {
        fetchMock.mock.restore();
        mocks.forEach((m) => m.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
        if (previousFallback === undefined) delete process.env.IMAGE_ALLOW_PAID_FALLBACK;
        else process.env.IMAGE_ALLOW_PAID_FALLBACK = previousFallback;
    }
});

test('fallback across paid providers is on by default and can be switched off explicitly', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const previousAllow = process.env.IMAGE_ALLOW_PAID_FALLBACK;
    const previousDisable = process.env.IMAGE_DISABLE_PAID_FALLBACK;
    delete process.env.IMAGE_ALLOW_PAID_FALLBACK;
    delete process.env.IMAGE_DISABLE_PAID_FALLBACK;
    const list = [
        row({ id: 'broken', name: 'Broken', kind: 'openai', isDefault: true, priority: 1, baseUrl: 'http://broken.invalid/v1', model: 'm' }),
        row({ id: 'good', name: 'Good', kind: 'openai', priority: 2, baseUrl: 'http://good.invalid/v1', model: 'm' }),
    ];
    const mocks = mockRepo(list, { broken: 'k1', good: 'k2' });
    const urls: string[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('good.invalid')) return imageResponse();
        return new Response('nope', { status: 500 });
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square' });
        assert.equal(out, path.join(root, 'scene.png'), 'default settings fall back to the next configured provider');
        assert.ok(urls.some((url) => url.includes('good.invalid')));
    } finally {
        fetchMock.mock.restore();
        mocks.forEach((m) => m.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
        if (previousAllow === undefined) delete process.env.IMAGE_ALLOW_PAID_FALLBACK;
        else process.env.IMAGE_ALLOW_PAID_FALLBACK = previousAllow;
        if (previousDisable === undefined) delete process.env.IMAGE_DISABLE_PAID_FALLBACK;
        else process.env.IMAGE_DISABLE_PAID_FALLBACK = previousDisable;
    }
});

test('IMAGE_DISABLE_PAID_FALLBACK keeps the chain to local providers only', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const previousDisable = process.env.IMAGE_DISABLE_PAID_FALLBACK;
    process.env.IMAGE_DISABLE_PAID_FALLBACK = 'true';
    const list = [
        row({ id: 'broken', name: 'Broken', kind: 'openai', isDefault: true, priority: 1, baseUrl: 'http://broken.invalid/v1', model: 'm' }),
        row({ id: 'good', name: 'Good', kind: 'openai', priority: 2, baseUrl: 'http://good.invalid/v1', model: 'm' }),
    ];
    const mocks = mockRepo(list, { broken: 'k1', good: 'k2' });
    const urls: string[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any) => {
        const url = String(input);
        urls.push(url);
        return new Response('nope', { status: 500 });
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square' });
        assert.equal(out, '');
        assert.ok(!urls.some((url) => url.includes('good.invalid')));
    } finally {
        fetchMock.mock.restore();
        mocks.forEach((m) => m.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
        if (previousDisable === undefined) delete process.env.IMAGE_DISABLE_PAID_FALLBACK;
        else process.env.IMAGE_DISABLE_PAID_FALLBACK = previousDisable;
    }
});

test('strict mode reports every attempted provider without leaking keys', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const list = [
        row({ id: 'p1', name: 'P1', kind: 'openai', isDefault: true, priority: 1, baseUrl: 'http://p1.invalid/v1', model: 'm' }),
    ];
    const mocks = mockRepo(list, { p1: 'sk-leak-123' });
    const fetchMock = mock.method(globalThis, 'fetch', async () => new Response('bad', { status: 500 }));
    try {
        await assert.rejects(
            () => generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square', strict: true }),
            (error: Error) => {
                assert.match(error.message, /No usable image provider/);
                assert.match(error.message, /P1/);
                assert.ok(!error.message.includes('sk-leak-123'));
                return true;
            },
        );
    } finally {
        fetchMock.mock.restore();
        mocks.forEach((m) => m.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('an explicitly chosen chat-only provider is skipped and a usable provider finishes the scene', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const list = [
        row({ id: 'gw', name: 'FreeLLMAPI', kind: 'freellmapi', isDefault: true, priority: 1, baseUrl: 'http://gw.invalid/v1', model: 'auto' }),
        row({ id: 'img', name: 'OpenAI Image', kind: 'openai', priority: 2, baseUrl: 'http://img.invalid/v1', model: 'gpt-image-1' }),
    ];
    const mocks = mockRepo(list, { gw: 'k-gw', img: 'k-img' });
    const imagePosts: string[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
        const url = String(input);
        if (String(init?.method ?? 'GET') === 'POST') imagePosts.push(url);
        if (url.includes('img.invalid')) return imageResponse();
        throw new Error(`no network for this test: ${url}`);
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square', providerId: 'gw' });
        assert.equal(out, path.join(root, 'scene.png'));
        assert.ok(imagePosts.length > 0);
        assert.ok(imagePosts.every((url) => !url.includes('gw.invalid')), 'chat-only provider never generates images');
    } finally {
        fetchMock.mock.restore();
        mocks.forEach((m) => m.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});
