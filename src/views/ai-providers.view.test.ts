import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request } from 'express';
import { aiProvidersPage } from './ai-providers.view.js';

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
    assert.match(html, /JSON\.parse\(rawAdapter\)/);
    assert.match(html, /IMAGE_ADAPTERS_JSON/);
});
