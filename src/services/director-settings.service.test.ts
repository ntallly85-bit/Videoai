import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DirectorSettingsService } from './director-settings.service.js';
import type { DirectorSettings } from '../infrastructure/persistence/director-settings-repository.js';

const base: DirectorSettings = {
    enabled: true,
    providerId: null,
    hookFirst: true,
    variablePacing: true,
    directionLanguage: 'ar',
    updatedAt: new Date(0).toISOString(),
};

function serviceWith(settings: DirectorSettings, providers: { get: (id: string) => any; selectProvider: () => any }) {
    const repository = {
        get: () => settings,
        update: (patch: Partial<DirectorSettings>) => ({ ...settings, ...patch, updatedAt: new Date().toISOString() }),
    };
    return new DirectorSettingsService(repository, providers);
}

test('director settings resolve to AI only with an enabled provider', () => {
    const provider = { id: 'ai_1', name: 'Local', model: 'qwen', enabled: true };
    const service = serviceWith(base, { get: () => provider, selectProvider: () => provider });
    const runtime = service.resolve();
    assert.equal(runtime.mode, 'ai');
    assert.equal(runtime.provider?.id, 'ai_1');

    const disabled = serviceWith({ ...base, enabled: false }, { get: () => provider, selectProvider: () => provider });
    const fallback = disabled.resolve();
    assert.equal(fallback.mode, 'heuristic');
    assert.match(fallback.mode === 'heuristic' ? fallback.reason : '', /disabled/);
});

test('director settings reject assigning a disabled provider', () => {
    const provider = { id: 'ai_1', name: 'Local', model: 'qwen', enabled: false };
    const service = serviceWith(base, { get: () => provider, selectProvider: () => provider });
    assert.throws(() => service.update({ providerId: 'ai_1' }), /disabled/);
});

test('director settings fall back when no provider is available', () => {
    const service = serviceWith(base, {
        get: () => {
            throw new Error('not found');
        },
        selectProvider: () => {
            throw new Error('No enabled AI provider is configured.');
        },
    });
    const runtime = service.resolve();
    assert.equal(runtime.mode, 'heuristic');
    assert.match(runtime.mode === 'heuristic' ? runtime.reason : '', /No enabled AI provider/);
});
