import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { generateSceneVideo, isVideoGenEnabled } from './gen-video.js';

// Exercise the production provider path with a fetch mock only (no network).
process.env.NODE_ENV = 'production';

function savedVideoProvider() {
    return {
        id: 'saved-video-provider', name: 'Saved Video Provider', kind: 'sora', enabled: true,
        isDefault: true, priority: 1, baseUrl: 'http://mock.invalid/v1', model: 'sora-2',
        credentials: [], models: [], status: 'healthy', hasApiKey: true, createdAt: '', updatedAt: '',
    } as any;
}

test('video generation uses a saved provider (baseUrl + model + key) with mocked fetch only', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-saved-video-provider-'));
    const previousEnv = { ...process.env };
    for (const key of ['VIDEO_GEN_PROVIDER', 'VIDEO_GEN_API_KEY', 'VIDEO_GEN_BASE_URL', 'VIDEO_GEN_MODEL', 'OPENAI_API_KEY']) delete process.env[key];

    const all = mock.method(aiProviderRepository, 'all', () => [savedVideoProvider()]);
    const get = mock.method(aiProviderRepository, 'get', () => savedVideoProvider());
    const secret = mock.method(aiProviderRepository, 'secret', () => 'test-only-video-key');
    const requests: Array<{ url: string; authorization?: string }> = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, authorization: new Headers(init?.headers).get('Authorization') || undefined });
        if (url.includes('/videos/generations')) {
            return new Response(JSON.stringify({ data: [{ url: 'http://mock.invalid/video.mp4' }] }), {
                status: 200, headers: { 'Content-Type': 'application/json' },
            });
        }
        if (url.includes('video.mp4')) {
            return new Response(Buffer.from('mock-video-bytes'), { status: 200 });
        }
        return new Response('', { status: 503 });
    });
    try {
        assert.equal(isVideoGenEnabled(), true, 'a saved video provider must enable the video engine');

        const output = await generateSceneVideo({
            prompt: 'a mock scene', outDir: root, filename: 'scene.mp4', orientation: 'landscape', durationSec: 5,
        });
        assert.equal(output, path.join(root, 'scene.mp4'));
        assert.ok(fs.existsSync(output));
        assert.equal(fs.readFileSync(output, 'utf8'), 'mock-video-bytes');

        const submit = requests.find((item) => item.url.includes('/videos/generations'));
        assert.equal(submit?.url, 'http://mock.invalid/v1/videos/generations');
        assert.equal(submit?.authorization, 'Bearer test-only-video-key');
    } finally {
        fetchMock.mock.restore();
        secret.mock.restore();
        get.mock.restore();
        all.mock.restore();
        process.env = previousEnv;
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('video generation falls back to VIDEO_GEN_* env when no saved provider exists', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-env-video-provider-'));
    const previousEnv = { ...process.env };
    delete process.env.VIDEO_GEN_PROVIDER;
    process.env.VIDEO_GEN_API_KEY = 'env-only-key';
    process.env.VIDEO_GEN_BASE_URL = 'http://env.invalid/v1';
    process.env.VIDEO_GEN_MODEL = 'env-model';

    const all = mock.method(aiProviderRepository, 'all', () => [] as any);
    const requests: Array<{ url: string; authorization?: string; body?: any }> = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, authorization: new Headers(init?.headers).get('Authorization') || undefined, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (url.includes('/videos/generations')) {
            return new Response(JSON.stringify({ data: [{ url: 'http://env.invalid/out.mp4' }] }), { status: 200 });
        }
        if (url.includes('out.mp4')) return new Response(Buffer.from('env-video'), { status: 200 });
        return new Response('', { status: 503 });
    });
    try {
        const output = await generateSceneVideo({ prompt: 'p', outDir: root, filename: 'e.mp4', orientation: 'portrait' });
        assert.ok(output && fs.existsSync(output));
        const submit = requests.find((item) => item.url.includes('/videos/generations'));
        assert.equal(submit?.url, 'http://env.invalid/v1/videos/generations');
        assert.equal(submit?.authorization, 'Bearer env-only-key');
        assert.equal(submit?.body?.model, 'env-model');
    } finally {
        fetchMock.mock.restore();
        all.mock.restore();
        process.env = previousEnv;
        fs.rmSync(root, { recursive: true, force: true });
    }
});
