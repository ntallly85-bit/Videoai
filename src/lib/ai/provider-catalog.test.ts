import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    PROVIDER_PRESETS,
    capabilitiesFor,
    defaultsFor,
    getPreset,
    listPresets,
    normalizeProviderKind,
    protocolFor,
    requiresApiKey,
    supportsCapability,
} from './provider-catalog.js';

const VALID_PROTOCOLS = new Set(['openai', 'anthropic', 'gemini', 'ollama', 'cohere', 'azure-openai', 'cloudflare', 'custom']);
const VALID_CAPABILITIES = new Set([
    'text',
    'vision',
    'embeddings',
    'image-generation',
    'image-reference',
    'video-generation',
    'tts',
    'transcription',
    'music',
]);

test('provider catalog ships at least 70 presets with unique ids', () => {
    assert.ok(PROVIDER_PRESETS.length >= 70, `expected >= 70 presets, got ${PROVIDER_PRESETS.length}`);
    const ids = PROVIDER_PRESETS.map((preset) => preset.id);
    assert.equal(new Set(ids).size, ids.length, 'preset ids must be unique');
});

test('every preset declares a known protocol and valid capabilities', () => {
    for (const preset of listPresets()) {
        assert.ok(VALID_PROTOCOLS.has(preset.protocol), `${preset.id}: unknown protocol ${preset.protocol}`);
        assert.ok(preset.capabilities.length > 0, `${preset.id}: must declare at least one capability`);
        for (const capability of preset.capabilities) {
            assert.ok(VALID_CAPABILITIES.has(capability), `${preset.id}: unknown capability ${capability}`);
        }
        assert.match(preset.defaultBaseUrl, /^https?:\/\//, `${preset.id}: base URL must be http(s)`);
        assert.ok(preset.label.length > 0, `${preset.id}: label required`);
    }
});

test('legacy kinds still resolve to a preset', () => {
    for (const kind of ['ollama', 'gemini', 'groq', 'openrouter', 'cloudflare', 'sambanova', 'openai-compatible']) {
        assert.ok(getPreset(kind), `legacy kind ${kind} must resolve`);
    }
});

test('aliases normalize to canonical presets', () => {
    assert.equal(normalizeProviderKind('Claude'), 'anthropic');
    assert.equal(normalizeProviderKind('google-gemini'), 'gemini');
    assert.equal(normalizeProviderKind('kimi'), 'moonshot');
    assert.equal(protocolFor('claude'), 'anthropic');
    assert.equal(protocolFor('unknown-vendor'), 'openai');
});

test('capability and default helpers behave for known and unknown kinds', () => {
    assert.equal(supportsCapability('openai', 'image-generation'), true);
    assert.equal(supportsCapability('openai', 'image-reference'), true);
    assert.equal(supportsCapability('groq', 'image-generation'), false);
    assert.deepEqual(capabilitiesFor('unknown-vendor'), ['text']);
    assert.equal(requiresApiKey('ollama'), false);
    assert.equal(requiresApiKey('groq'), true);
    assert.equal(requiresApiKey('unknown-vendor'), true);
    assert.equal(defaultsFor('groq')?.baseUrl, 'https://api.groq.com/openai/v1');
    assert.equal(defaultsFor('does-not-exist'), undefined);
});
