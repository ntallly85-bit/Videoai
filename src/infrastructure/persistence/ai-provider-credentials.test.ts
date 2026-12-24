import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { AiProviderRepository, orderCredentialsForUse, type ProviderCredentialRecord } from './ai-provider-repository.js';

process.env.AI_PROVIDER_ENCRYPTION_KEY = process.env.AI_PROVIDER_ENCRYPTION_KEY || 'test-encryption-key-for-unit-tests';

function tempRepo(): { repo: AiProviderRepository; dir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-providers-'));
    return { repo: new AiProviderRepository(path.join(dir, 'ai-providers.json')), dir };
}

function credential(id: string, overrides: Partial<ProviderCredentialRecord> = {}): ProviderCredentialRecord {
    return {
        id,
        encryptedValue: 'x',
        hint: '••••1234',
        status: 'active',
        useCount: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        ...overrides,
    };
}

test('provider supports many credentials per provider and never exposes secrets', () => {
    const { repo, dir } = tempRepo();
    try {
        const provider = repo.create({ name: 'Groq', kind: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama', apiKey: 'key-one-1111' });
        assert.equal(provider.credentials.length, 1);
        assert.equal(provider.hasApiKey, true);
        assert.equal(provider.credentials[0].hint, '••••1111');
        assert.equal('encryptedValue' in provider.credentials[0], false);

        repo.addCredential(provider.id, 'key-two-2222', 'secondary');
        repo.addCredential(provider.id, 'key-three-3333');
        const listed = repo.listCredentials(provider.id);
        assert.equal(listed.length, 3);
        assert.deepEqual(listed.map((item) => item.hint).sort(), ['••••1111', '••••2222', '••••3333'].sort());
        assert.equal(listed.some((item) => 'encryptedValue' in item), false);

        assert.deepEqual(repo.secrets(provider.id).sort(), ['key-one-1111', 'key-two-2222', 'key-three-3333'].sort());

        repo.removeCredential(provider.id, listed[0].id);
        assert.equal(repo.listCredentials(provider.id).length, 2);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('rotation skips credentials that are cooling down', () => {
    const now = Date.parse('2026-01-01T00:05:00.000Z');
    const active = credential('a', { lastUsedAt: '2026-01-01T00:04:00.000Z', useCount: 5 });
    const cooling = credential('b', { status: 'cooldown', cooldownUntil: '2026-01-01T00:10:00.000Z' });
    const expired = credential('c', { status: 'cooldown', cooldownUntil: '2026-01-01T00:01:00.000Z', useCount: 1 });
    const ordered = orderCredentialsForUse([active, cooling, expired], now).map((item) => item.id);
    assert.deepEqual(ordered, ['c', 'a']);
});

test('a failed credential is marked for cooldown and reordered', () => {
    const { repo, dir } = tempRepo();
    try {
        const provider = repo.create({ name: 'Groq', kind: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama', apiKey: 'k-1' });
        const [first] = repo.listCredentials(provider.id);
        repo.markCredentialResult(provider.id, first.id, false, 'HTTP 401');
        const [after] = repo.listCredentials(provider.id);
        assert.equal(after.status, 'cooldown');
        assert.equal(after.lastError, 'HTTP 401');
        assert.ok(after.cooldownUntil);
        assert.equal(repo.credentials(provider.id).length, 0, 'cooling keys are excluded from rotation');
        assert.equal(repo.secrets(provider.id).length, 0);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('legacy single-key records migrate to the credentials array', () => {
    const { repo, dir } = tempRepo();
    const file = path.join(dir, 'ai-providers.json');
    try {
        // Write a legacy record by hand: one encryptedApiKey, no credentials array.
        const seedRepo = new AiProviderRepository(file);
        seedRepo.create({ name: 'Seed', kind: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama', apiKey: 'legacy-key-9999' });
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        raw[0].encryptedApiKey = raw[0].credentials[0].encryptedValue;
        raw[0].apiKeyHint = raw[0].credentials[0].hint;
        delete raw[0].credentials;
        fs.writeFileSync(file, JSON.stringify(raw, null, 2));

        const reloaded = new AiProviderRepository(file);
        const [provider] = reloaded.all();
        assert.equal(provider.credentials.length, 1);
        assert.equal(provider.credentials[0].hint, '••••9999');
        assert.equal(reloaded.secret(provider.id), 'legacy-key-9999');
        // The legacy fields are stripped on the next write.
        reloaded.addCredential(provider.id, 'extra-key');
        const persisted = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.equal('encryptedApiKey' in persisted[0], false);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('update with apiKey replaces the primary key in place', () => {
    const { repo, dir } = tempRepo();
    try {
        const provider = repo.create({ name: 'Groq', kind: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama', apiKey: 'old-key-0000' });
        repo.addCredential(provider.id, 'second-key-1111');
        const before = repo.listCredentials(provider.id);
        repo.update(provider.id, { apiKey: 'new-key-2222' });
        const after = repo.listCredentials(provider.id);
        assert.equal(after.length, 2);
        assert.equal(after[0].id, before[0].id);
        assert.equal(after[0].hint, '••••2222');
        assert.equal(after[1].hint, '••••1111');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
