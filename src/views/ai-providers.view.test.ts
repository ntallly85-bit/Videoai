import assert from 'node:assert/strict';
import vm from 'node:vm';
import { test } from 'node:test';
import type { Request } from 'express';
import { aiProvidersPage } from './ai-providers.view.js';
import { PROVIDER_PRESETS } from '../lib/ai/provider-catalog.js';

test('AI providers page includes director controls and Ollama discovery', () => {
    const html = aiProvidersPage({} as Request, 'test-nonce');
    assert.match(html, /id="director-form"/);
    assert.match(html, /id="director-provider"/);
    assert.match(html, /name="hookFirst"/);
    assert.match(html, /name="variablePacing"/);
    assert.match(html, /name="directionLanguage"/);
    assert.match(html, /\/api\/ai\/director\/settings/);
    assert.match(html, /id="preview-form"/);
    assert.match(html, /\/api\/ai\/director\/preview/);
    assert.match(html, /preview-table/);
    assert.match(html, /id="ollama-form"/);
    assert.match(html, /\/api\/ai\/ollama\/discover/);
    assert.match(html, /nonce="test-nonce"/);
});

test('AI providers page exposes identity and adapter inputs', () => {
    const html = aiProvidersPage({} as Request, 'test-nonce');
    assert.match(html, /id="identity-form"/);
    assert.match(html, /name="characterRefs"/);
    assert.match(html, /name="referenceStrategy"/);
    assert.match(html, /name="imageAdapter"/);
    assert.match(html, /JSON\.parse\(/);
    assert.match(html, /IMAGE_ADAPTERS_JSON/);
});

test('AI providers page renders the unified image providers section with free discovery', () => {
    const html = aiProvidersPage({} as Request, 'test-nonce');
    assert.match(html, /id="image-providers"/);
    assert.match(html, /مزوّدات الصور الموحّدة/);
    assert.match(html, /id="img-discover-provider"/);
    assert.match(html, /id="img-discover-btn"/);
    assert.match(html, /\/image-discovery/);
    // Never render a raw key or encrypted credential blob.
    assert.doesNotMatch(html, /"apiKey"\s*:/);
    assert.doesNotMatch(html, /encryptedValue/);
});

test('every inline script on the page is valid JavaScript', () => {
    const html = aiProvidersPage({} as Request, 'test-nonce');
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    assert.ok(scripts.length > 0);
    scripts.forEach((code, index) => {
        assert.doesNotThrow(() => new vm.Script(code), `inline script #${index} has a syntax error`);
    });
});

test('AI providers page exposes the full searchable provider catalog', () => {
    const html = aiProvidersPage({} as Request, 'test-nonce');
    assert.ok(PROVIDER_PRESETS.length >= 70, `expected at least 70 presets, got ${PROVIDER_PRESETS.length}`);
    assert.match(html, new RegExp(`المزوّدات المباشرة \\(${PROVIDER_PRESETS.length}\\)`));
    assert.match(html, /pm-catalog-grid/);
    assert.match(html, /pm-catalog-search/);
    assert.match(html, /data-catalog-filter="image"/);
    assert.match(html, /data-panel="direct">/);
    assert.match(html, /placeholder="http:\/\/127\.0\.0\.1:3001\/v1"/);
});
