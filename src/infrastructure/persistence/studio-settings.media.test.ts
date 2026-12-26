import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_STUDIO_SETTINGS,
    mergeSettings,
    normalizeStudioSettings,
} from './studio-settings-repository.js';

test('media.imageProviderId defaults to null', () => {
    assert.equal(DEFAULT_STUDIO_SETTINGS.media.imageProviderId, null);
    assert.equal(normalizeStudioSettings({}).media.imageProviderId, null);
});

test('media.imageProviderId is preserved and can be cleared', () => {
    const normalized = normalizeStudioSettings({ media: { imageProviderId: 'p_image_1' } });
    assert.equal(normalized.media.imageProviderId, 'p_image_1');

    const cleared = normalizeStudioSettings({ media: { imageProviderId: null } });
    assert.equal(cleared.media.imageProviderId, null);

    const merged = mergeSettings(normalizeStudioSettings({}), { media: { imageProviderId: 'p_image_2' } });
    assert.equal(merged.media.imageProviderId, 'p_image_2');
    assert.equal(merged.media.reuseAssets, true);
});
