import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { AiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { AiProviderService } from './ai-provider.service.js';

process.env.AI_PROVIDER_ENCRYPTION_KEY = process.env.AI_PROVIDER_ENCRYPTION_KEY || 'test-encryption-key-for-unit-tests';

test('chat rotates to the next key when the first one is rejected', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-rotation-'));
    const repo = new AiProviderRepository(path.join(dir, 'ai-providers.json'));
    const service = new AiProviderService(repo);
    const realFetch = (globalThis as any).fetch;
    const seenKeys: string[] = [];
    let attempt = 0;
    (globalThis as any).fetch = async (_url: any, init: any) => {
        attempt += 1;
        seenKeys.push(String(init?.headers?.Authorization || ''));
        if (attempt === 1) return new Response('unauthorized', { status: 401 });
        return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: { total_tokens: 3 } }), { status: 200 });
    };
    try {
        const provider = repo.create({
            name: 'Groq',
            kind: 'groq',
            baseUrl: 'https://api.groq.com/openai/v1',
            model: 'llama',
            apiKey: 'first-key-aaaa',
        });
        repo.addCredential(provider.id, 'second-key-bbbb');

        const result = await service.chat([{ role: 'user', content: 'hi' }], provider.id);
        assert.equal(result.content, 'OK');
        assert.equal(result.providerId, provider.id);
        assert.equal(seenKeys.length, 2, 'both keys should be attempted');
        assert.notEqual(seenKeys[0], seenKeys[1]);

        const credentials = repo.listCredentials(provider.id);
        assert.equal(credentials.filter((item) => item.status === 'cooldown').length, 1);
        assert.equal(credentials.filter((item) => item.status === 'active').length, 1);
    } finally {
        (globalThis as any).fetch = realFetch;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('chat surfaces a clear error for a non-chat protocol', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-protocol-'));
    const repo = new AiProviderRepository(path.join(dir, 'ai-providers.json'));
    const service = new AiProviderService(repo);
    try {
        const provider = repo.create({
            name: 'Runway',
            kind: 'runway',
            baseUrl: 'https://api.dev.runwayml.com/v1',
            model: 'gen3a_turbo',
            apiKey: 'k',
        });
        await assert.rejects(() => service.chat([{ role: 'user', content: 'hi' }], provider.id), /not a chat protocol/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
