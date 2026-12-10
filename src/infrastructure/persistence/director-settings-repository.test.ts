import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { DirectorSettingsRepository } from './director-settings-repository.js';

test('director settings persist atomically and fall back to defaults', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-director-'));
    const file = path.join(dir, 'director-settings.json');
    try {
        const repository = new DirectorSettingsRepository(file);
        const defaults = repository.get();
        assert.equal(defaults.enabled, true);
        assert.equal(defaults.providerId, null);
        assert.equal(defaults.hookFirst, true);
        assert.equal(defaults.variablePacing, true);
        assert.equal(defaults.directionLanguage, 'ar');

        repository.update({ enabled: false, providerId: 'ai_test', hookFirst: false, directionLanguage: 'en' });
        const reloaded = new DirectorSettingsRepository(file).get();
        assert.equal(reloaded.enabled, false);
        assert.equal(reloaded.providerId, 'ai_test');
        assert.equal(reloaded.hookFirst, false);
        assert.equal(reloaded.variablePacing, true);
        assert.equal(reloaded.directionLanguage, 'en');

        fs.writeFileSync(file, 'not-json');
        assert.equal(new DirectorSettingsRepository(file).get().enabled, true);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
