import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    rankImageCandidates,
    toUnifiedImageProvider,
    unifiedImageProviders,
    type UnifiedImageProvider,
} from './image-providers.service.js';

function provider(overrides: Record<string, unknown>): any {
    return {
        id: 'p1', name: 'Provider', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1',
        enabled: true, isDefault: false, credentials: [], models: [], status: 'unknown', hasApiKey: true,
        priority: 999, createdAt: '', updatedAt: '', ...overrides,
    };
}

function row(overrides: Partial<UnifiedImageProvider>): UnifiedImageProvider {
    return {
        id: 'r1', providerId: 'p1', source: 'VideoAI', name: 'R', kind: 'openai', model: 'm', protocol: 'openai',
        imageSupport: 'declared', supportsImageGeneration: true, connected: true, status: 'healthy',
        hasApiKey: true, requiresApiKey: true, isLocal: false, priority: 999, isDefault: false, enabled: true,
        lastTestResult: 'unknown', ...overrides,
    };
}

test('unified: internal OpenAI provider is declared image-capable', () => {
    const u = toUnifiedImageProvider(provider({ id: 'o', name: 'OpenAI', kind: 'openai' }));
    assert.equal(u.source, 'VideoAI');
    assert.equal(u.imageSupport, 'declared');
    assert.equal(u.supportsImageGeneration, true);
    assert.equal(u.protocol, 'openai');
});

test('unified: custom vendor with an adapter is declared; without one is incompatible', () => {
    assert.equal(toUnifiedImageProvider(provider({ kind: 'stability', name: 'Stability' })).imageSupport, 'declared');
    const midjourney = toUnifiedImageProvider(provider({ kind: 'midjourney', name: 'Midjourney' }));
    assert.equal(midjourney.imageSupport, 'incompatible');
    assert.equal(midjourney.supportsImageGeneration, false);
});

test('unified: local ComfyUI stays declared (env-driven) and is not marked incompatible', () => {
    const comfy = toUnifiedImageProvider(provider({ kind: 'comfyui', name: 'ComfyUI', baseUrl: 'http://127.0.0.1:8188', model: 'sd15' }));
    assert.equal(comfy.imageSupport, 'declared');
    assert.equal(comfy.supportsImageGeneration, true);
    assert.equal(comfy.isLocal, true);
    assert.match(String(comfy.note), /COMFYUI_URL/);
});

test('unified: text-only vendor is chat-only and excluded from selection', () => {
    const groq = toUnifiedImageProvider(provider({ kind: 'groq', name: 'Groq' }));
    assert.equal(groq.imageSupport, 'chat-only');
    assert.equal(groq.supportsImageGeneration, false);
});

test('unified: FreeLLMAPI is a candidate only when an image model is present, else unknown', () => {
    const withImage = toUnifiedImageProvider(provider({ kind: 'freellmapi', name: 'FreeLLMAPI', models: ['gpt-4o', 'flux-schnell'] }));
    assert.equal(withImage.source, 'FreeLLMAPI');
    assert.equal(withImage.imageSupport, 'candidate');
    assert.equal(withImage.supportsImageGeneration, true);

    const chatOnlyModels = toUnifiedImageProvider(provider({ kind: 'freellmapi', name: 'FreeLLMAPI', models: ['gpt-4o'] }));
    assert.equal(chatOnlyModels.imageSupport, 'unknown');
    assert.equal(chatOnlyModels.supportsImageGeneration, false);
});

test('unified listing is ordered by default then priority, never exposing keys', () => {
    const list = unifiedImageProviders([
        provider({ id: 'a', name: 'A', priority: 2 }),
        provider({ id: 'b', name: 'B', priority: 1, isDefault: true }),
        provider({ id: 'c', name: 'C', priority: 5 }),
    ]);
    assert.deepEqual(list.map((item) => item.id), ['b', 'a', 'c']);
    const serialized = JSON.stringify(list);
    assert.ok(!/"apiKey"\s*:/i.test(serialized), 'no raw apiKey field');
    assert.ok(!/"secret"\s*:/i.test(serialized), 'no raw secret field');
    assert.ok(!serialized.includes('encryptedValue'), 'no encrypted secrets');
});

test('rank: skips chat-only/incompatible/missing-key/cooling providers', () => {
    const result = rankImageCandidates([
        row({ id: 'ok', name: 'OK' }),
        row({ id: 'chat', name: 'Chat', imageSupport: 'chat-only', supportsImageGeneration: false }),
        row({ id: 'inc', name: 'Inc', imageSupport: 'incompatible', supportsImageGeneration: false }),
        row({ id: 'nokey', name: 'NoKey', hasApiKey: false }),
        row({ id: 'cool', name: 'Cool', excludedUntil: new Date(Date.now() + 60_000).toISOString() }),
    ]);
    assert.deepEqual(result.ordered.map((item) => item.id), ['ok']);
    const reasons = Object.fromEntries(result.skipped.map((item) => [item.id, item.reason]));
    assert.equal(reasons.chat, 'chat-only');
    assert.equal(reasons.inc, 'incompatible');
    assert.equal(reasons.nokey, 'missing-key');
    assert.equal(reasons.cool, 'cooling-down');
});

test('rank: user default goes first, then priority order', () => {
    const result = rankImageCandidates(
        [
            row({ id: 'p-high', name: 'High', priority: 1 }),
            row({ id: 'p-default', name: 'Default', priority: 50, isDefault: true }),
            row({ id: 'p-mid', name: 'Mid', priority: 10 }),
        ],
        { allowPaidFallback: true },
    );
    assert.deepEqual(result.ordered.map((item) => item.id), ['p-default', 'p-high', 'p-mid']);
});

test('rank: a different paid fallback needs explicit consent, local fallback does not', () => {
    const rows = [
        row({ id: 'first', name: 'First', isDefault: true }),
        row({ id: 'paid2', name: 'Paid2', priority: 2 }),
        row({ id: 'local', name: 'Local', priority: 3, isLocal: true }),
    ];
    const withoutConsent = rankImageCandidates(rows);
    assert.deepEqual(withoutConsent.ordered.map((item) => item.id), ['first', 'local']);
    assert.equal(withoutConsent.skipped.find((item) => item.id === 'paid2')?.reason, 'paid-fallback-needs-consent');

    const withConsent = rankImageCandidates(rows, { allowPaidFallback: true });
    assert.deepEqual(withConsent.ordered.map((item) => item.id), ['first', 'paid2', 'local']);
});
