import assert from 'node:assert/strict';
import vm from 'node:vm';
import { test } from 'node:test';
import type { Request } from 'express';
import { settingsPage } from './settings.view.js';

test('settings media section offers an independent image-provider selector', () => {
    const html = settingsPage({} as Request, 'test-nonce');
    assert.match(html, /id="media-image-provider"/);
    assert.match(html, /data-path="media\.imageProviderId"/);
    assert.match(html, /\/api\/ai\/image-providers/);
    assert.doesNotMatch(html, /"apiKey"\s*:/);
    assert.doesNotMatch(html, /encryptedValue/);
});

test('every inline script on the settings page is valid JavaScript', () => {
    const html = settingsPage({} as Request, 'test-nonce');
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    assert.ok(scripts.length > 0);
    scripts.forEach((code, index) => {
        assert.doesNotThrow(() => new vm.Script(code), `inline script #${index} has a syntax error`);
    });
});
