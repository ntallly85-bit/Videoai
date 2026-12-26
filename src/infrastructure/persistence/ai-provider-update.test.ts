import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { NotFoundError } from '../../lib/errors.js';
import { aiProviderUpdateSchema } from '../../schemas/api.schemas.js';
import { AiProviderRepository } from './ai-provider-repository.js';

process.env.AI_PROVIDER_ENCRYPTION_KEY = process.env.AI_PROVIDER_ENCRYPTION_KEY || 'test-encryption-key-for-unit-tests';

function tempRepo(): { repo: AiProviderRepository; dir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-provider-update-'));
    return { repo: new AiProviderRepository(path.join(dir, 'ai-providers.json')), dir };
}

test('editing only the base URL keeps the provider id, encrypted key, default flag, stats and rotation settings', () => {
    const { repo, dir } = tempRepo();
    try {
        const created = repo.create({
            name: 'FreeLLMAPI',
            kind: 'freellmapi',
            baseUrl: 'http://127.0.0.1:3002/v1',
            model: 'auto',
            apiKey: 'sk-test-6257',
            isDefault: true,
            enabled: true,
            priority: 1,
            routingMode: 'round-robin',
            fallbackProviderIds: ['ai_fallback_1'],
            excludedModels: ['slow-model'],
        });
        repo.recordSuccess(created.id, { model: 'auto', latencyMs: 120 });

        const patch = aiProviderUpdateSchema.parse({ baseUrl: 'http://127.0.0.1:3001/v1' });
        const updated = repo.update(created.id, patch);

        assert.equal(updated.id, created.id, 'id must not change when editing');
        assert.equal(updated.baseUrl, 'http://127.0.0.1:3001/v1');
        assert.equal(updated.isDefault, true, 'default flag must survive a base-URL edit');
        assert.equal(updated.enabled, true);
        assert.equal(updated.priority, 1);
        assert.equal(updated.routingMode, 'round-robin');
        assert.deepEqual(updated.fallbackProviderIds, ['ai_fallback_1']);
        assert.deepEqual(updated.excludedModels, ['slow-model']);
        assert.equal(updated.hasApiKey, true, 'encrypted key must survive a base-URL edit');
        assert.equal(updated.credentials.length, 1);
        assert.equal(updated.credentials[0].hint, '••••6257');
        assert.equal(updated.stats?.successes, 1);
        assert.equal('encryptedValue' in updated.credentials[0], false);

        // The persisted key still decrypts to the original value.
        assert.deepEqual(repo.secrets(created.id), ['sk-test-6257']);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a stale provider id fails loudly and names the id (no silent success)', () => {
    const { repo, dir } = tempRepo();
    try {
        const created = repo.create({ name: 'FreeLLMAPI', kind: 'freellmapi', baseUrl: 'http://127.0.0.1:3001/v1', model: 'auto' });
        const stale = 'ai_1798313959799_186cb795';
        for (const run of [
            () => repo.update(stale, { baseUrl: 'http://127.0.0.1:3001/v1' }),
            () => repo.get(stale),
            () => repo.remove(stale),
        ]) {
            assert.throws(run, (error: unknown) => {
                assert.ok(error instanceof NotFoundError);
                assert.match((error as Error).message, /AI provider not found/);
                assert.match((error as Error).message, new RegExp(stale));
                return true;
            });
        }
        // The real provider is untouched.
        assert.equal(repo.get(created.id).id, created.id);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('the update schema never injects enabled/isDefault for a base-URL-only PATCH', () => {
    const patch = aiProviderUpdateSchema.parse({ baseUrl: 'http://127.0.0.1:3001/v1' });
    assert.deepEqual(Object.keys(patch), ['baseUrl']);
});
