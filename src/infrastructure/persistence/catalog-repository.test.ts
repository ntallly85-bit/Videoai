import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { JsonCatalogRepository, type ProjectRecord } from './catalog-repository';

test('catalog repository persists create, update and delete atomically', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-catalog-'));
    const file = path.join(dir, 'projects.json');
    try {
        const repository = new JsonCatalogRepository<ProjectRecord>(file);
        const created = repository.create({ kind: 'project', name: 'Demo', description: 'Initial', archived: false });
        assert.match(created.id, /^project_/);
        assert.equal(repository.all().length, 1);
        const updated = repository.update(created.id, { description: 'Updated' });
        assert.equal(updated.description, 'Updated');
        const reloaded = new JsonCatalogRepository<ProjectRecord>(file);
        assert.equal(reloaded.get(created.id).description, 'Updated');
        reloaded.remove(created.id);
        assert.equal(reloaded.all().length, 0);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
