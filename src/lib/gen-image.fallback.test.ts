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
    ];
}

function imageResponse() {
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('img').toString('base64') }] }), {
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
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('img.invalid')) return imageResponse();
        throw new Error(`gateway must not be called for images: ${url}`);
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square' });
        assert.equal(out, path.join(root, 'scene.png'));
        assert.ok(fs.existsSync(out));
        assert.ok(urls.length > 0 && urls.every((url) => !url.includes('gw.invalid')), urls.join(','));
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

test('a paid provider is not used as a fallback without consent', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const previousFallback = process.env.IMAGE_ALLOW_PAID_FALLBACK;
    delete process.env.IMAGE_ALLOW_PAID_FALLBACK;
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
        if (previousFallback === undefined) delete process.env.IMAGE_ALLOW_PAID_FALLBACK;
        else process.env.IMAGE_ALLOW_PAID_FALLBACK = previousFallback;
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

test('an explicitly chosen chat-only provider is rejected, not swapped silently', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-fallback-'));
    const list = [
        row({ id: 'gw', name: 'FreeLLMAPI', kind: 'freellmapi', isDefault: true, priority: 1, baseUrl: 'http://gw.invalid/v1', model: 'auto' }),
        row({ id: 'img', name: 'OpenAI Image', kind: 'openai', priority: 2, baseUrl: 'http://img.invalid/v1', model: 'gpt-image-1' }),
    ];
    const mocks = mockRepo(list, { gw: 'k-gw', img: 'k-img' });
    const urls: string[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any) => {
        urls.push(String(input));
        return imageResponse();
    });
    try {
        await assert.rejects(
            () => generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene.png', orientation: 'square', providerId: 'gw', strict: true }),
            /No usable image provider/,
        );
        assert.ok(!urls.some((url) => url.includes('gw.invalid') || url.includes('img.invalid')));
    } finally {
        fetchMock.mock.restore();
        mocks.forEach((m) => m.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});
