import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { AiProviderRepository } from './ai-provider-repository.js';
import { ServiceUnavailableError } from '../../lib/errors.js';

function tempRepo(): { repo: AiProviderRepository; file: string; dir: string } {
    process.env.AI_PROVIDER_ENCRYPTION_KEY = 'storage-test-key-0123456789abcdef';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-storage-'));
    const file = path.join(dir, 'ai-providers.json');
    return { repo: new AiProviderRepository(file), file, dir };
}

const provider = (name: string) => ({ name, kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });

test('writes leave no temp files and release the lock', () => {
    const { repo, file, dir } = tempRepo();
    try {
        repo.create(provider('alpha'));
        repo.create(provider('beta'));
        assert.equal(repo.all().length, 2);
        const leftovers = fs.readdirSync(dir).filter((name) => name.endsWith('.tmp') || name.endsWith('.lock'));
        assert.deepEqual(leftovers, []);
        assert.ok(fs.existsSync(file));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('each write snapshots the previous file to .bak', () => {
    const { repo, file, dir } = tempRepo();
    try {
        repo.create(provider('alpha'));
        assert.equal(fs.existsSync(`${file}.bak`), false, 'no backup before the first write');
        repo.create(provider('beta'));
        const backup = JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8'));
        assert.equal(backup.length, 1);
        assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 2);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a corrupt catalog is recovered from the backup instead of being wiped', () => {
    const { repo, file, dir } = tempRepo();
    try {
        repo.create(provider('alpha'));
        repo.create(provider('beta'));
        fs.writeFileSync(file, '{ this is not json');
        const recovered = repo.all();
        assert.equal(recovered.length, 1);
        assert.equal(recovered[0].name, 'alpha');
        assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 1, 'primary file is repaired');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a corrupt catalog with no backup refuses to be overwritten', () => {
    const { repo, file, dir } = tempRepo();
    try {
        fs.writeFileSync(file, 'garbage');
        assert.throws(() => repo.all(), ServiceUnavailableError);
        assert.throws(() => repo.create(provider('alpha')), ServiceUnavailableError);
        assert.equal(fs.readFileSync(file, 'utf8'), 'garbage', 'unreadable data must survive');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a stale lock from a crashed process is reclaimed', () => {
    const { repo, file, dir } = tempRepo();
    try {
        const lock = `${file}.lock`;
        fs.writeFileSync(lock, '99999');
        const past = new Date(Date.now() - 60_000);
        fs.utimesSync(lock, past, past);
        repo.create(provider('alpha'));
        assert.equal(repo.all().length, 1);
        assert.equal(fs.existsSync(lock), false);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('a failed mutation releases the lock and writes nothing', () => {
    const { repo, file, dir } = tempRepo();
    try {
        repo.create(provider('alpha'));
        const before = fs.readFileSync(file, 'utf8');
        assert.throws(() => repo.create(provider('alpha')), /already exists/);
        assert.equal(fs.readFileSync(file, 'utf8'), before);
        assert.equal(fs.existsSync(`${file}.lock`), false);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('credential mutations persist under the lock', () => {
    const { repo, dir } = tempRepo();
    try {
        const created = repo.create(provider('alpha'));
        const first = repo.addCredential(created.id, 'sk-first');
        const second = repo.addCredential(created.id, 'sk-second');
        assert.notEqual(first.id, second.id);
        repo.markCredentialResult(created.id, first.id, false, 'rate limited');
        const reloaded = new AiProviderRepository(path.join(dir, 'ai-providers.json')).listCredentials(created.id);
        assert.equal(reloaded.length, 2);
        const cooled = reloaded.find((credential) => credential.id === first.id);
        assert.equal(cooled?.status, 'cooldown');
        repo.removeCredential(created.id, second.id);
        assert.equal(repo.listCredentials(created.id).length, 1);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
