import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { workspaceSection } from '../src/views/home/components/workspace.component';

describe('mobile workspace view', () => {
    const html = workspaceSection(
        'عنوان تجريبي',
        'قصة تجريبية',
        '<option value="music.mp3">music.mp3</option>',
        '<option value="voice.mp3">voice.mp3</option>',
        '<option value="arabic">العربية</option>',
    );

    it('renders an RTL Arabic studio shell with the required controls', () => {
        for (const id of [
            'workspace',
            'generate-form',
            'title',
            'script',
            'script-metrics',
            'voice-sheet',
            'style-sheet',
            'advanced-sheet',
            'ai-sheet',
            'generate-start-btn',
            'generate-btn-label',
            'generate-error-modal',
            'generate-error-title',
            'generate-error-message',
            'generate-retry-btn',
            'generate-error-close',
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
            'form-status',
        ]) {
            assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
        }
        assert.match(html, /dir="rtl"/);
        assert.match(html, /lang="ar"/);
        assert.match(html, /توليد الفيديو/);
        assert.match(html, /إعادة المحاولة/);
        assert.match(html, /نافذة|generate-error-modal/);
    });

    it('does not render the removed setup, hero, or tips sections', () => {
        assert.doesNotMatch(html, /id="setup-form"/);
        assert.doesNotMatch(html, /id="setup-section"/);
        assert.doesNotMatch(html, /id="hero"/);
        assert.doesNotMatch(html, /id="tips"/);
    });

    it('escapes the default title and script before rendering', () => {
        const escaped = workspaceSection('<script>alert(1)</script>', '<b>unsafe</b>', '', '', '');
        assert.match(escaped, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
        assert.match(escaped, /&lt;b&gt;unsafe&lt;\/b&gt;/);
        assert.doesNotMatch(escaped, /<script>alert\(1\)<\/script>/);
    });
});
