import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { AiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { AiProviderService } from './ai-provider.service.js';

process.env.AI_PROVIDER_ENCRYPTION_KEY = process.env.AI_PROVIDER_ENCRYPTION_KEY || 'test-encryption-key-for-unit-tests';

function tempService(): { repo: AiProviderRepository; service: AiProviderService; dir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-provider-ids-'));
    const repo = new AiProviderRepository(path.join(dir, 'ai-providers.json'));
    return { repo, service: new AiProviderService(repo), dir };
}

test('update, get and listModels all resolve the same current provider id', async () => {
    const { repo, service, dir } = tempService();
    const created = repo.create({
        name: 'FreeLLMAPI',
        kind: 'freellmapi',
        baseUrl: 'http://127.0.0.1:3002/v1',
        model: 'auto',
        apiKey: 'sk-test-6257',
    });

    const seen: Array<[string, string]> = [];
    const realGet = repo.get.bind(repo);
    const realUpdate = repo.update.bind(repo);
    const patched = repo as unknown as { get: typeof repo.get; update: typeof repo.update };
    patched.get = (id: string) => { seen.push(['get', id]); return realGet(id); };
    patched.update = (id: string, patch: Parameters<typeof repo.update>[1]) => { seen.push(['update', id]); return realUpdate(id, patch); };

    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(
        JSON.stringify({ data: [{ id: 'model-a' }, { id: 'model-b' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

    try {
        const updated = service.update(created.id, { baseUrl: 'http://127.0.0.1:3001/v1' });
        assert.equal(updated.id, created.id);
        assert.equal(service.get(created.id).id, created.id);
        const models = await service.listModels(created.id);
        assert.deepEqual(models, ['model-a', 'model-b']);
    } finally {
        globalThis.fetch = realFetch;
        fs.rmSync(dir, { recursive: true, force: true });
    }

    assert.ok(seen.length >= 3, `expected get/update calls, saw ${JSON.stringify(seen)}`);
    for (const [op, id] of seen) assert.equal(id, created.id, `${op} used a stale id: ${id}`);
    assert.ok(seen.some(([op]) => op === 'get'));
    assert.ok(seen.some(([op]) => op === 'update'));
});
