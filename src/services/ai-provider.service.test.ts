import test from 'node:test';
import assert from 'node:assert/strict';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { resetGenericAdapterCache } from '../lib/ai/image-providers/generic-http.js';
import { AiProviderService } from './ai-provider.service.js';

// Image probes go through gen-image, which is disabled outside production.
process.env.NODE_ENV = 'production';

test('Model Router prefers enabled Ollama when no default is configured', () => {
    const service = new AiProviderService();
    const local = { id: 'ollama-1', kind: 'ollama', enabled: true, baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:0.5b' } as any;
    const cloud = { id: 'cloud-1', kind: 'groq', enabled: true, baseUrl: 'https://api.groq.com/openai/v1', model: 'llama', isDefault: false } as any;
    const originalAll = aiProviderRepository.all;
    const originalGet = aiProviderRepository.get;
    const originalDefault = aiProviderRepository.getDefault;
    try {
        aiProviderRepository.all = () => [local, cloud] as any;
        aiProviderRepository.getDefault = () => undefined;
        aiProviderRepository.get = (id: string) => id === local.id ? local : cloud;
        assert.equal(service.selectProvider().id, local.id);
        assert.throws(() => {
            aiProviderRepository.all = () => [cloud] as any;
            service.selectProvider();
        }, /No enabled AI provider/);
    } finally {
        aiProviderRepository.all = originalAll;
        aiProviderRepository.get = originalGet;
        aiProviderRepository.getDefault = originalDefault;
    }
});

test('Model Router honors an explicitly configured default provider', () => {
    const service = new AiProviderService();
    const cloud = { id: 'cloud-1', kind: 'groq', enabled: true, isDefault: true } as any;
    const originalGetDefault = aiProviderRepository.getDefault;
    const originalGet = aiProviderRepository.get;
    try {
        aiProviderRepository.getDefault = () => cloud;
        aiProviderRepository.get = () => cloud;
        assert.equal(service.selectProvider().id, cloud.id);
    } finally {
        aiProviderRepository.getDefault = originalGetDefault;
        aiProviderRepository.get = originalGet;
    }
});

test('Ollama discovery creates a provider only when models are installed', async () => {
    const service = new AiProviderService();
    const originalFetch = globalThis.fetch;
    const originalAll = aiProviderRepository.all;
    const originalCreate = aiProviderRepository.create;
    const created: any[] = [];
    try {
        aiProviderRepository.all = () => [] as any;
        aiProviderRepository.create = ((input: any) => {
            const record = { id: 'ollama-new', ...input, models: [], status: 'unknown' };
            created.push(record);
            return record;
        }) as typeof aiProviderRepository.create;
        globalThis.fetch = (async () => ({
            ok: true,
            json: async () => ({ models: [{ name: 'qwen2.5:0.5b' }, { name: 'llama3.2:1b' }] }),
        })) as unknown as typeof fetch;
        const result = await service.discoverOllama('http://127.0.0.1:11434');
        assert.deepEqual(result.models, ['qwen2.5:0.5b', 'llama3.2:1b']);
        assert.equal(created.length, 1);
        assert.equal(created[0].model, 'qwen2.5:0.5b');

        created.length = 0;
        globalThis.fetch = (async () => ({ ok: true, json: async () => ({ models: [] }) })) as unknown as typeof fetch;
        const empty = await service.discoverOllama('http://127.0.0.1:11434');
        assert.equal(empty.provider, null);
        assert.equal(created.length, 0);
    } finally {
        globalThis.fetch = originalFetch;
        aiProviderRepository.all = originalAll;
        aiProviderRepository.create = originalCreate;
    }
});

test('Ollama discovery marks a saved provider as failed when unreachable', async () => {
    const service = new AiProviderService();
    const originalFetch = globalThis.fetch;
    const originalAll = aiProviderRepository.all;
    const originalUpdate = aiProviderRepository.update;
    const updates: any[] = [];
    try {
        aiProviderRepository.all = () => [
            { id: 'ollama-1', kind: 'ollama', enabled: true, baseUrl: 'http://127.0.0.1:11434', name: 'Ollama (Local)' },
        ] as any;
        aiProviderRepository.update = ((id: string, patch: any) => {
            updates.push({ id, patch });
            return { id, ...patch } as any;
        }) as typeof aiProviderRepository.update;
        globalThis.fetch = (async () => {
            throw new Error('connect ECONNREFUSED');
        }) as typeof fetch;
        await assert.rejects(() => service.discoverOllama('http://127.0.0.1:11434'), /ECONNREFUSED/);
        assert.equal(updates.length, 1);
        assert.equal(updates[0].id, 'ollama-1');
        assert.equal(updates[0].patch.status, 'failed');
    } finally {
        globalThis.fetch = originalFetch;
        aiProviderRepository.all = originalAll;
        aiProviderRepository.update = originalUpdate;
    }
});

test('testImage renders one throwaway image and reports the size', async () => {
    const service = new AiProviderService();
    const originalGet = aiProviderRepository.get;
    const originalSecret = aiProviderRepository.secret;
    const originalUpdate = aiProviderRepository.update;
    const previousAdapters = process.env.IMAGE_ADAPTERS_JSON;
    const realFetch = (globalThis as any).fetch;
    const patches: any[] = [];
    try {
        process.env.IMAGE_ADAPTERS_JSON = JSON.stringify({
            'probe-vendor': { request: { path: '/generate' }, response: { b64Path: 'b64' } },
        });
        resetGenericAdapterCache();
        aiProviderRepository.get = () => ({
            id: 'p_probe', name: 'probe', kind: 'probe-vendor', baseUrl: 'https://probe.test',
            model: 'm1', enabled: true, credentials: [{ id: 'c1' }],
        } as any);
        aiProviderRepository.secret = () => 'k';
        aiProviderRepository.update = ((_id: string, patch: any) => { patches.push(patch); return {} as any; }) as any;
        const probePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(120, 3)]);
        (globalThis as any).fetch = async (url: any) => {
            if (String(url).includes('8188')) throw new Error('comfyui offline');
            return new Response(JSON.stringify({ b64: probePng.toString('base64') }), { status: 200 });
        };
        const result = await service.testImage('p_probe');
        assert.equal(result.ok, true, result.error);
        assert.equal(result.bytes, probePng.length);
        assert.equal(patches.at(-1)?.status, 'healthy');
    } finally {
        (globalThis as any).fetch = realFetch;
        aiProviderRepository.get = originalGet;
        aiProviderRepository.secret = originalSecret;
        aiProviderRepository.update = originalUpdate;
        if (previousAdapters === undefined) delete process.env.IMAGE_ADAPTERS_JSON;
        else process.env.IMAGE_ADAPTERS_JSON = previousAdapters;
        resetGenericAdapterCache();
    }
});

test('testImage reports the reason when the provider has no image adapter', async () => {
    const service = new AiProviderService();
    const originalGet = aiProviderRepository.get;
    const originalUpdate = aiProviderRepository.update;
    const patches: any[] = [];
    try {
        aiProviderRepository.get = () => ({
            id: 'p_audio', name: 'audio', kind: 'stability-audio', baseUrl: 'https://api.stability.ai',
            model: 'm1', enabled: true, credentials: [{ id: 'c1' }],
        } as any);
        aiProviderRepository.update = ((_id: string, patch: any) => { patches.push(patch); return {} as any; }) as any;
        const result = await service.testImage('p_audio');
        assert.equal(result.ok, false);
        assert.match(String(result.error), /No usable image provider/);
        assert.equal(patches.at(-1)?.status, 'failed');
    } finally {
        aiProviderRepository.get = originalGet;
        aiProviderRepository.update = originalUpdate;
    }
});

test('provider test runs a real chat request and reports latency and reply', async () => {
    const service = new AiProviderService();
    const provider = {
        id: 'groq-1',
        kind: 'groq',
        name: 'Groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        model: 'llama-3.1-8b-instant',
        enabled: true,
    } as any;
    const originalFetch = globalThis.fetch;
    const originalGet = aiProviderRepository.get;
    const originalSecrets = aiProviderRepository.secretEntries;
    const originalUpdate = aiProviderRepository.update;
    const updates: any[] = [];
    try {
        aiProviderRepository.get = () => provider;
        aiProviderRepository.secretEntries = (() => []) as typeof aiProviderRepository.secretEntries;
        aiProviderRepository.update = ((id: string, patch: any) => {
            updates.push({ id, patch });
            return { ...provider, ...patch };
        }) as typeof aiProviderRepository.update;
        globalThis.fetch = (async (url: string | URL | Request) => {
            assert.match(String(url), /\/chat\/completions$/);
            return { ok: true, json: async () => ({ choices: [{ message: { content: 'OK' } }] }) } as Response;
        }) as typeof fetch;
        const result = await service.test(provider.id);
        assert.equal(result.ok, true);
        assert.equal(result.mode, 'text');
        assert.equal(result.reply, 'OK');
        assert.equal(typeof result.latencyMs, 'number');
        assert.ok(result.latencyMs >= 0);
        assert.equal(updates.length, 1);
        assert.equal(updates[0].patch.status, 'healthy');
    } finally {
        globalThis.fetch = originalFetch;
        aiProviderRepository.get = originalGet;
        aiProviderRepository.secretEntries = originalSecrets;
        aiProviderRepository.update = originalUpdate;
    }
});

test('provider test uses the image probe for image-only providers', async () => {
    const service = new AiProviderService();
    const provider = { id: 'flux-1', kind: 'flux', name: 'FLUX', baseUrl: 'https://api.bfl.ai/v1', model: 'flux-pro-1.1', enabled: true } as any;
    const originalGet = aiProviderRepository.get;
    const testImage = service.testImage;
    try {
        aiProviderRepository.get = () => provider;
        service.testImage = (async () => ({ ok: true, bytes: 2048 })) as typeof service.testImage;
        const result = await service.test(provider.id);
        assert.equal(result.ok, true);
        assert.equal(result.mode, 'image');
        assert.equal(result.bytes, 2048);
        assert.equal(typeof result.latencyMs, 'number');
    } finally {
        aiProviderRepository.get = originalGet;
        service.testImage = testImage;
    }
});
