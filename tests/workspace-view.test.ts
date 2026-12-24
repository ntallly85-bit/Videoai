import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { workspaceSection } from '../src/views/home/components/workspace.component';

describe('build screen view', () => {
    const html = workspaceSection('عنوان تجريبي', 'قصة تجريبية');

    it('renders only the creation essentials', () => {
        for (const id of [
            'workspace',
            'generate-form',
            'title',
            'script',
            'script-metrics',
            'presetId',
            'form-status',
            'generate-start-btn',
            'generate-btn-label',
            'generate-error-modal',
            'generate-error-title',
            'generate-error-message',
            'generate-retry-btn',
            'generate-error-close',
        ]) {
            assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
        }
        assert.match(html, /dir="rtl"/);
        assert.match(html, /lang="ar"/);
        assert.match(html, /توليد الفيديو/);
        assert.match(html, /إعادة المحاولة/);
    });

    it('moves advanced production controls out of the build screen', () => {
        for (const id of [
            'voice-sheet',
            'style-sheet',
            'advanced-sheet',
            'ai-sheet',
            'showText',
            'subtitle-config',
            'personalAudio',
            'backgroundMusic',
            'projectId',
            'templateId',
            'characterId',
            'channelId',
            'defaultVideo',
            'enableReview',
            'add-media-btn',
            'asset-gallery',
            'ai-prompt',
            'generate-ai',
            'voice',
            'language',
        ]) {
            assert.doesNotMatch(html, new RegExp(`id="${id}"`), `#${id} should live in the settings center`);
        }
        assert.doesNotMatch(html, /href="\/settings/);
        assert.doesNotMatch(html, /href="\/ai-providers"/);
        assert.doesNotMatch(html, /class="build-summary"/);
        assert.doesNotMatch(html, /class="settings-links"/);
    });

    it('does not render the removed setup, hero, or tips sections', () => {
        assert.doesNotMatch(html, /id="setup-form"/);
        assert.doesNotMatch(html, /id="setup-section"/);
        assert.doesNotMatch(html, /id="hero"/);
        assert.doesNotMatch(html, /id="tips"/);
    });

    it('escapes the default title and script before rendering', () => {
        const escaped = workspaceSection('<script>alert(1)</script>', '<b>unsafe</b>');
        assert.match(escaped, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
        assert.match(escaped, /&lt;b&gt;unsafe&lt;\/b&gt;/);
        assert.doesNotMatch(escaped, /<script>alert\(1\)<\/script>/);
    });
});
