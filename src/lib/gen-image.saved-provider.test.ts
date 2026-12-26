import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { generateSceneImage } from './gen-image.js';

// This test exercises the production provider path with a fetch mock only.
process.env.NODE_ENV = 'production';

test('AI image generation selects a saved default image provider key using mocked fetch only', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-saved-image-provider-'));
    const all = mock.method(aiProviderRepository, 'all', () => [{
        id: 'saved-image-provider', name: 'Saved Image Provider', kind: 'openai', enabled: true,
        isDefault: true, priority: 1, baseUrl: 'http://mock.invalid/v1', model: 'gpt-image-1',
        credentials: [], models: [], status: 'healthy', hasApiKey: true, createdAt: '', updatedAt: '',
    }] as any);
    const get = mock.method(aiProviderRepository, 'get', () => ({
        id: 'saved-image-provider', name: 'Saved Image Provider', kind: 'openai', enabled: true,
        isDefault: true, priority: 1, baseUrl: 'http://mock.invalid/v1', model: 'gpt-image-1',
        credentials: [], models: [], status: 'healthy', createdAt: '', updatedAt: '',
    } as any));
    const secret = mock.method(aiProviderRepository, 'secret', () => 'test-only-key');
    const find = mock.method(aiProviderRepository, 'find', () => undefined as any);
    const recordSuccess = mock.method(aiProviderRepository, 'recordSuccess', () => undefined);
    const recordFailure = mock.method(aiProviderRepository, 'recordFailure', () => undefined);
    const excludeFor = mock.method(aiProviderRepository, 'excludeFor', () => ({}) as any);
    const update = mock.method(aiProviderRepository, 'update', () => ({}) as any);
    const requests: Array<{ url: string; authorization?: string }> = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, authorization: new Headers(init?.headers).get('Authorization') || undefined });
        if (url.includes('/images/generations')) {
            return new Response(JSON.stringify({ data: [{ b64_json: Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(120, 1)]).toString('base64') }] }), {
                status: 200, headers: { 'Content-Type': 'application/json' },
            });
        }
        return new Response('', { status: 503 });
    });
    try {
        const output = await generateSceneImage({
            prompt: 'a mock scene', outDir: root, filename: 'scene.jpg', orientation: 'landscape',
        });
        assert.equal(output, path.join(root, 'scene.jpg'));
        assert.ok(fs.existsSync(output));
        const request = requests.find((item) => item.url.includes('/images/generations'));
        assert.equal(request?.url, 'http://mock.invalid/v1/images/generations');
        assert.equal(request?.authorization, 'Bearer test-only-key');
    } finally {
        fetchMock.mock.restore();
        update.mock.restore();
        excludeFor.mock.restore();
        recordFailure.mock.restore();
        recordSuccess.mock.restore();
        find.mock.restore();
        secret.mock.restore();
        get.mock.restore();
        all.mock.restore();
        fs.rmSync(root, { recursive: true, force: true });
    }
});
