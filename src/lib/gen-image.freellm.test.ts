import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { generateSceneImage } from './gen-image.js';

process.env.NODE_ENV = 'production';
process.env.IMAGE_GEN_TIMEOUT_MS = '5000';

type Row = Record<string, unknown>;

/** A real PNG header plus padding, so the magic-byte check accepts it. */
function pngBytes(): Buffer {
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(120, 0x01)]);
}

function routerRow(over: Row = {}): Row {
    return {
        id: 'ai_router', name: 'FreeLLMAPI', kind: 'freellmapi',
        baseUrl: 'http://gw.invalid/v1', model: 'auto',
        enabled: true, isDefault: true, priority: 1,
        credentials: [], models: ['gpt-4o'], status: 'healthy', hasApiKey: true,
        imageSupport: { endpoint: 'supported', models: [], autoModel: true, checkedAt: new Date().toISOString() },
        createdAt: '', updatedAt: '',
        ...over,
    };
}

function openaiRow(over: Row = {}): Row {
    return {
        id: 'ai_openai', name: 'OpenAI Images', kind: 'openai',
        baseUrl: 'http://img.invalid/v1', model: 'gpt-image-1',
        enabled: true, isDefault: false, priority: 2,
        credentials: [], models: [], status: 'healthy', hasApiKey: true,
        createdAt: '', updatedAt: '',
        ...over,
    };
}

function mockRepo(list: Row[], secrets: Record<string, string>) {
    return [
        mock.method(aiProviderRepository, 'all', () => list as any),
        mock.method(aiProviderRepository, 'get', (id: string) => {
            const found = list.find((item) => item.id === id);
            if (!found) throw new Error(`AI provider not found: ${id}`);
            return found as any;
        }),
        mock.method(aiProviderRepository, 'find', (id: string) => list.find((item) => item.id === id) as any),
        mock.method(aiProviderRepository, 'secret', (id: string) => secrets[id] ?? ''),
        mock.method(aiProviderRepository, 'recordSuccess', () => undefined),
        mock.method(aiProviderRepository, 'recordFailure', () => undefined),
        mock.method(aiProviderRepository, 'excludeFor', () => ({}) as any),
        mock.method(aiProviderRepository, 'update', () => ({}) as any),
    ];
}

type Call = { url: string; method: string; body?: any; headers: Record<string, string> };

function fetchMock(handler: (call: Call) => Response | Promise<Response>) {
    const calls: Call[] = [];
    const impl = mock.method(globalThis, 'fetch', async (input: any, init?: any) => {
        const call: Call = {
            url: String(input),
            method: String(init?.method ?? 'GET'),
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
            headers: { ...(init?.headers ?? {}) },
        };
        calls.push(call);
        // No local ComfyUI in unit tests: fail fast so the provider path is used.
        if (call.url.includes('127.0.0.1:8188')) throw new Error('comfyui offline');
        return handler(call);
    });
    return { impl, calls };
}

function tmpRoot(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-freellm-image-'));
}

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('generates through FreeLLMAPI /v1/images/generations with model "auto" and stores the b64 image', async () => {
    const root = tmpRoot();
    const list = [routerRow()];
    const mocks = mockRepo(list, { ai_router: 'gw-secret' });
    const { impl, calls } = fetchMock(() => json({ created: 1, data: [{ b64_json: pngBytes().toString('base64') }] }));
    try {
        const out = await generateSceneImage({ prompt: 'a red apple', outDir: root, filename: 'scene-1.png', orientation: 'square' });
        assert.equal(out, path.join(root, 'scene-1.png'));
        assert.ok(fs.existsSync(out));
        assert.deepEqual(fs.readFileSync(out).subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

        const post = calls.find((call) => call.method === 'POST' && call.url.endsWith('/images/generations'));
        assert.ok(post, 'a POST was made');
        assert.equal(post!.url, 'http://gw.invalid/v1/images/generations');
        assert.equal(post!.body.model, 'auto');
        assert.equal(post!.body.response_format, 'b64_json');
        assert.equal(post!.body.prompt, 'a red apple');
        assert.equal(post!.headers.Authorization, 'Bearer gw-secret');
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('accepts a url response and downloads the image', async () => {
    const root = tmpRoot();
    const list = [routerRow()];
    const mocks = mockRepo(list, { ai_router: 'k' });
    const { impl, calls } = fetchMock((call) => {
        if (call.method === 'POST') return json({ data: [{ url: 'http://cdn.invalid/one.png' }] });
        return new Response(new Uint8Array(pngBytes()), { status: 200, headers: { 'Content-Type': 'image/png' } });
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-2.png' });
        assert.ok(fs.existsSync(out));
        assert.equal(calls.filter((call) => call.url === 'http://cdn.invalid/one.png').length, 1);
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('accepts a data: URI in the url field without a second request', async () => {
    const root = tmpRoot();
    const mocks = mockRepo([routerRow()], { ai_router: 'k' });
    const { impl, calls } = fetchMock(() =>
        json({ data: [{ url: `data:image/png;base64,${pngBytes().toString('base64')}` }] }),
    );
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-3.png' });
        assert.ok(fs.existsSync(out));
        assert.equal(calls.filter((call) => call.url.endsWith('/images/generations')).length, 1, 'no download request for an inline image');
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('a non-image body is rejected, and the next provider still produces the scene', async () => {
    const root = tmpRoot();
    const list = [routerRow(), openaiRow()];
    const mocks = mockRepo(list, { ai_router: 'k1', ai_openai: 'k2' });
    const { impl, calls } = fetchMock((call) => {
        if (call.url.includes('gw.invalid')) return json({ data: [{ b64_json: Buffer.from('<html>oops</html>').toString('base64') }] });
        return json({ data: [{ b64_json: pngBytes().toString('base64') }] });
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-4.png' });
        assert.ok(fs.existsSync(out));
        assert.ok(calls.some((call) => call.url.includes('gw.invalid')));
        assert.ok(calls.some((call) => call.url.includes('img.invalid')));
        assert.equal(fs.statSync(out).size > 64, true);
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('a 429 puts the provider on cooldown and falls back to the next one', async () => {
    const root = tmpRoot();
    const list = [routerRow(), openaiRow()];
    const mocks = mockRepo(list, { ai_router: 'k1', ai_openai: 'k2' });
    const excludeMock = mock.method(aiProviderRepository, 'excludeFor', () => ({}) as any);
    const { impl } = fetchMock((call) => {
        if (call.url.includes('gw.invalid')) return json({ error: { message: 'rate limited' } }, 429);
        return json({ data: [{ b64_json: pngBytes().toString('base64') }] });
    });
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-5.png' });
        assert.ok(fs.existsSync(out));
        assert.equal(excludeMock.mock.callCount(), 1);
        assert.equal(excludeMock.mock.calls[0].arguments[0], 'ai_router');
    } finally {
        impl.mock.restore();
        excludeMock.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('a stale imageProviderId never blocks the fallback chain', async () => {
    const root = tmpRoot();
    const mocks = mockRepo([openaiRow()], { ai_openai: 'k2' });
    const { impl } = fetchMock(() => json({ data: [{ b64_json: pngBytes().toString('base64') }] }));
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-6.png', providerId: 'ai_deleted_long_ago' });
        assert.ok(fs.existsSync(out), 'generation continued past the unknown id');
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('a chat-only router is probed but never asked to generate', async () => {
    const root = tmpRoot();
    const row = routerRow({ imageSupport: undefined, models: ['gpt-4o', 'qwen2.5-vl-72b-instruct'] });
    const mocks = mockRepo([row], { ai_router: 'k' });
    const { impl, calls } = fetchMock((call) => {
        if (call.method === 'GET' && call.url.endsWith('/v1/models')) return json({ data: [{ id: 'gpt-4o' }] });
        if (call.method === 'GET') return new Response('', { status: 404 });
        throw new Error(`must not POST for images: ${call.url}`);
    });
    try {
        await assert.rejects(
            () => generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-7.png', strict: true }),
            /No usable image provider/,
        );
        assert.equal(calls.filter((call) => call.method === 'POST' && call.url.endsWith('/images/generations')).length, 0);
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('a vision-only router is never treated as an image provider', async () => {
    const root = tmpRoot();
    const row = routerRow({
        models: ['qwen2.5-vl-72b-instruct', 'gpt-4o'],
        imageSupport: { endpoint: 'unknown', models: [], autoModel: false, checkedAt: new Date().toISOString() },
    });
    const mocks = mockRepo([row], { ai_router: 'k' });
    const { impl, calls } = fetchMock(() => json({ data: [{ b64_json: pngBytes().toString('base64') }] }));
    try {
        await assert.rejects(
            () => generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-8.png', strict: true }),
            /No usable image provider/,
        );
        assert.equal(calls.filter((call) => call.method === 'POST' && call.url.endsWith('/images/generations')).length, 0);
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('an existing valid scene image is reused without spending a request', async () => {
    const root = tmpRoot();
    const dest = path.join(root, 'scene-9.png');
    fs.writeFileSync(dest, pngBytes());
    const mocks = mockRepo([routerRow()], { ai_router: 'k' });
    const { impl, calls } = fetchMock(() => json({ data: [{ b64_json: pngBytes().toString('base64') }] }));
    try {
        const out = await generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-9.png' });
        assert.equal(out, dest);
        assert.equal(calls.length, 0, 'no network call for an already-generated scene');
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('no provider path ever puts the key in the error text', async () => {
    const root = tmpRoot();
    const mocks = mockRepo([routerRow()], { ai_router: 'super-secret-key' });
    const { impl } = fetchMock(() => json({ error: { message: 'invalid key super-secret-key' } }, 401));
    try {
        await assert.rejects(
            () => generateSceneImage({ prompt: 'p', outDir: root, filename: 'scene-10.png', strict: true }),
            (error: Error) => {
                assert.ok(!error.message.includes('super-secret-key'), error.message);
                return true;
            },
        );
    } finally {
        impl.mock.restore();
        mocks.forEach((item) => item.mock.restore());
        fs.rmSync(root, { recursive: true, force: true });
    }
});
