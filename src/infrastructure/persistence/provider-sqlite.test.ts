import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { AiProviderRepository } from './ai-provider-repository.js';
import {
    createProviderStorage,
    isSqliteAvailable,
    JsonProviderStorage,
    resolveStorageKind,
    SqliteProviderStorage,
    type ProviderStorage,
} from './provider-storage.js';

process.env.AI_PROVIDER_ENCRYPTION_KEY = 'sqlite-test-key-0123456789abcdef';

// Node 22 needs --experimental-sqlite, so the backend is optional there.
const sqliteSkip = isSqliteAvailable() ? false : 'node:sqlite is not available on this runtime';

function tempDir(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-sqlite-'));
}

function sqliteRepo(dir: string, importFrom?: string): { repo: AiProviderRepository; storage: SqliteProviderStorage; dbPath: string } {
    const dbPath = path.join(dir, 'ai-providers.db');
    const storage = new SqliteProviderStorage(dbPath, (raw) => (raw && typeof raw === 'object' ? raw as never : null), importFrom);
    return { repo: new AiProviderRepository(storage), storage, dbPath };
}

const provider = (name: string) => ({ name, kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });

test('sqlite storage round-trips records in insertion order', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const { storage, dbPath } = sqliteRepo(dir);
    try {
        storage.write([{ id: 'a', name: 'A' } as never, { id: 'b', name: 'B' } as never]);
        assert.deepEqual(storage.read().map((record) => record.id), ['a', 'b']);
        assert.ok(fs.existsSync(dbPath));
        storage.write([{ id: 'c', name: 'C' } as never]);
        assert.deepEqual(storage.read().map((record) => record.id), ['c']);
    } finally {
        storage.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a throwing transaction writes nothing', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const { storage } = sqliteRepo(dir);
    try {
        storage.write([{ id: 'a', name: 'A' } as never]);
        assert.throws(() => storage.transaction((records) => {
            records.push({ id: 'b', name: 'B' } as never);
            throw new Error('boom');
        }), /boom/);
        assert.deepEqual(storage.read().map((record) => record.id), ['a']);
    } finally {
        storage.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('an empty sqlite catalog imports the legacy JSON catalog once', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const jsonPath = path.join(dir, 'ai-providers.json');
    const legacy = new JsonProviderStorage(jsonPath, (raw) => (raw && typeof raw === 'object' ? raw as never : null));
    legacy.write([{ id: 'legacy-1', name: 'L1' } as never, { id: 'legacy-2', name: 'L2' } as never]);
    const { storage } = sqliteRepo(dir, jsonPath);
    try {
        assert.deepEqual(storage.read().map((record) => record.id), ['legacy-1', 'legacy-2']);
        assert.ok(fs.existsSync(jsonPath), 'the legacy file is kept as a backup');
        storage.write([{ id: 'fresh', name: 'F' } as never]);
        storage.close();
        const reopened = new SqliteProviderStorage(path.join(dir, 'ai-providers.db'), (raw) => (raw && typeof raw === 'object' ? raw as never : null), jsonPath);
        try {
            assert.deepEqual(reopened.read().map((record) => record.id), ['fresh'], 'import runs only while the table is empty');
        } finally {
            reopened.close();
        }
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('the repository persists providers and encrypted keys over sqlite', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const { repo, storage, dbPath } = sqliteRepo(dir);
    try {
        const created = repo.create({ ...provider('alpha'), apiKey: 'sk-plaintext-123456' });
        const credential = repo.addCredential(created.id, 'sk-second-key-abcdef');
        repo.markCredentialResult(created.id, credential.id, false, 'rate limited');

        const reloaded = new AiProviderRepository(new SqliteProviderStorage(dbPath, (raw) => (raw && typeof raw === 'object' ? raw as never : null)));
        const record = reloaded.get(created.id);
        assert.equal(record.credentials.length, 2);
        assert.equal(record.credentials[1].status, 'cooldown');
        assert.deepEqual(reloaded.listCredentials(created.id).map((item) => item.hint), ['••••3456', '••••cdef']);
        const raw = fs.readFileSync(dbPath);
        assert.equal(raw.includes(Buffer.from('sk-plaintext-123456')), false, 'keys must not be stored in plaintext');
    } finally {
        storage.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('storage kind resolves from the argument, then the environment, defaulting to json', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const previous = process.env.AI_PROVIDER_STORAGE;
    const normalize = (raw: unknown) => (raw && typeof raw === 'object' ? raw as never : null);
    try {
        delete process.env.AI_PROVIDER_STORAGE;
        assert.equal(resolveStorageKind(), 'json');
        assert.ok(createProviderStorage({ filePath: path.join(dir, 'a.json'), dbPath: path.join(dir, 'a.db'), normalize }) instanceof JsonProviderStorage);
        process.env.AI_PROVIDER_STORAGE = 'sqlite';
        assert.equal(resolveStorageKind(), 'sqlite');
        const storage = createProviderStorage({ filePath: path.join(dir, 'b.json'), dbPath: path.join(dir, 'b.db'), normalize });
        assert.ok(storage instanceof SqliteProviderStorage);
        (storage as SqliteProviderStorage).close();
        assert.ok(createProviderStorage({ filePath: path.join(dir, 'c.json'), dbPath: path.join(dir, 'c.db'), normalize, kind: 'json' }) instanceof JsonProviderStorage);
    } finally {
        if (previous === undefined) delete process.env.AI_PROVIDER_STORAGE;
        else process.env.AI_PROVIDER_STORAGE = previous;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('the storage contract is satisfied by both backends', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const normalize = (raw: unknown) => (raw && typeof raw === 'object' ? raw as never : null);
    const json: ProviderStorage = new JsonProviderStorage(path.join(dir, 'catalog.json'), normalize);
    const sqlite = new SqliteProviderStorage(path.join(dir, 'catalog.db'), normalize);
    try {
        for (const storage of [json, sqlite]) {
            storage.write([{ id: 'x', name: 'X' } as never]);
            storage.transaction((records) => { records.push({ id: 'y', name: 'Y' } as never); });
            assert.deepEqual(storage.read().map((record) => record.id), ['x', 'y']);
        }
    } finally {
        sqlite.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a corrupt row is skipped instead of failing the whole catalog', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const normalize = (raw: unknown) => (raw && typeof raw === 'object' ? raw as never : null);
    const dbPath = path.join(dir, 'ai-providers.db');
    const storage = new SqliteProviderStorage(dbPath, normalize);
    try {
        storage.write([{ id: 'good', name: 'G' } as never]);
        const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (file: string) => { exec(sql: string): void; close(): void } };
        const db = new DatabaseSync(dbPath);
        db.exec("INSERT INTO providers (id, position, record, updated_at) VALUES ('bad', 5, '{not json', '2024-01-01')");
        db.close();
        assert.deepEqual(storage.read().map((record) => record.id), ['good']);
    } finally {
        storage.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('sqlite storage reopens after close', { skip: sqliteSkip }, () => {
    const dir = tempDir();
    const normalize = (raw: unknown) => (raw && typeof raw === 'object' ? raw as never : null);
    const dbPath = path.join(dir, 'ai-providers.db');
    const storage = new SqliteProviderStorage(dbPath, normalize);
    try {
        storage.write([{ id: 'kept', name: 'K' } as never]);
        storage.close();
        assert.deepEqual(storage.read().map((record) => record.id), ['kept']);
    } finally {
        storage.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('an unreadable JSON catalog without a backup refuses to be overwritten', () => {
    const dir = tempDir();
    const normalize = (raw: unknown) => (raw && typeof raw === 'object' ? raw as never : null);
    const jsonPath = path.join(dir, 'ai-providers.json');
    fs.writeFileSync(jsonPath, '{ this is not json');
    const storage = new JsonProviderStorage(jsonPath, normalize);
    try {
        assert.throws(() => storage.read(), /unreadable and no backup/);
        assert.throws(() => storage.transaction(() => { throw new Error('unreachable'); }), /unreadable and no backup/);
        assert.equal(fs.readFileSync(jsonPath, 'utf8'), '{ this is not json', 'the damaged file must be left alone');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
