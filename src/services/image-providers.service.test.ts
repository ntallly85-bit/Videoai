import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    effectiveImageModel,
    freeLlmImageState,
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
        imageSupport: 'declared', supportsImageGeneration: true, imageModels: [], effectiveModel: 'm',
        connected: true, status: 'healthy',
        hasApiKey: true, requiresApiKey: true, isLocal: false, priority: 999, isDefault: false, enabled: true,
        lastTestResult: 'unknown', ...overrides,
    };
}

const supported = { endpoint: 'supported' as const, models: [] as string[], autoModel: true, checkedAt: new Date().toISOString() };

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

test('FreeLLMAPI: an images route makes it a candidate that requests model "auto"', () => {
    const router = toUnifiedImageProvider(provider({ kind: 'freellmapi', name: 'FreeLLMAPI', model: 'auto', imageSupport: supported }));
    assert.equal(router.source, 'FreeLLMAPI');
    assert.equal(router.imageSupport, 'candidate');
    assert.equal(router.supportsImageGeneration, true);
    assert.equal(router.effectiveModel, 'auto');
});

test('FreeLLMAPI: a real image test marks it verified', () => {
    const router = toUnifiedImageProvider(provider({
        kind: 'freellmapi', name: 'FreeLLMAPI', model: 'auto',
        imageSupport: { ...supported, verifiedAt: new Date().toISOString() },
    }));
    assert.equal(router.imageSupport, 'verified');
    assert.equal(router.supportsImageGeneration, true);
});

test('FreeLLMAPI: discovered image models are surfaced; vision/chat ids are not', () => {
    const router = toUnifiedImageProvider(provider({
        kind: 'freellmapi', name: 'FreeLLMAPI', model: 'auto',
        models: ['gpt-4o', 'qwen2.5-vl-72b-instruct', 'flux-schnell'],
        imageSupport: { endpoint: 'unknown', models: ['dall-e-3'], autoModel: false, checkedAt: new Date().toISOString() },
    }));
    assert.deepEqual(router.imageModels, ['flux-schnell', 'dall-e-3']);
    assert.equal(router.imageSupport, 'candidate');
});

test('FreeLLMAPI: a router without an images route is incompatible, a bare one is unknown', () => {
    const unsupported = toUnifiedImageProvider(provider({
        kind: 'freellmapi', name: 'No Images', model: 'auto',
        imageSupport: { endpoint: 'unsupported', models: [], autoModel: false, checkedAt: new Date().toISOString() },
    }));
    assert.equal(unsupported.imageSupport, 'incompatible');
    assert.equal(unsupported.supportsImageGeneration, false);

    const unknown = toUnifiedImageProvider(provider({ kind: 'freellmapi', name: 'Undiscovered', model: 'auto' }));
    assert.equal(unknown.imageSupport, 'unknown');
    assert.equal(unknown.supportsImageGeneration, false);
});

test('FreeLLMAPI: a vision-only model list never counts as image support', () => {
    const state = freeLlmImageState(provider({
        kind: 'freellmapi', model: 'auto',
        models: ['qwen2.5-vl-72b-instruct', 'gpt-4o'],
        imageSupport: { endpoint: 'unknown', models: [], autoModel: false, checkedAt: new Date().toISOString() },
    }));
    assert.equal(state.support, 'unknown');
});

test('effective model keeps a concrete image model but falls back to auto for routers', () => {
    assert.equal(effectiveImageModel({ kind: 'freellmapi', model: 'flux-schnell' }), 'flux-schnell');
    assert.equal(effectiveImageModel({ kind: 'freellmapi', model: 'gpt-4o' }), 'auto');
    assert.equal(effectiveImageModel({ kind: 'openai', model: 'gpt-image-1' }), 'gpt-image-1');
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
    const result = rankImageCandidates([
        row({ id: 'p-high', name: 'High', priority: 1 }),
        row({ id: 'p-default', name: 'Default', priority: 50, isDefault: true }),
        row({ id: 'p-mid', name: 'Mid', priority: 10 }),
    ]);
    assert.deepEqual(result.ordered.map((item) => item.id), ['p-default', 'p-high', 'p-mid']);
});

test('rank: fallback across configured providers is on by default and can be restricted to local', () => {
    const rows = [
        row({ id: 'first', name: 'First', isDefault: true }),
        row({ id: 'paid2', name: 'Paid2', priority: 2 }),
        row({ id: 'local', name: 'Local', priority: 3, isLocal: true }),
    ];
    const byDefault = rankImageCandidates(rows);
    assert.deepEqual(byDefault.ordered.map((item) => item.id), ['first', 'paid2', 'local']);

    const localOnly = rankImageCandidates(rows, { allowPaidFallback: false });
    assert.deepEqual(localOnly.ordered.map((item) => item.id), ['local']);
    assert.equal(localOnly.skipped.find((item) => item.id === 'paid2')?.reason, 'paid-fallback-disabled');
});

test('rank: the chain is capped so a broken setup cannot loop', () => {
    const rows = Array.from({ length: 8 }, (_, index) => row({ id: `p${index}`, name: `P${index}`, priority: index + 1 }));
    const result = rankImageCandidates(rows, { maxCandidates: 3 });
    assert.deepEqual(result.ordered.map((item) => item.id), ['p0', 'p1', 'p2']);
});
