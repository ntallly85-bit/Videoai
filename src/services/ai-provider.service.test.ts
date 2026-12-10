import test from 'node:test';
import assert from 'node:assert/strict';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { AiProviderService } from './ai-provider.service.js';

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
