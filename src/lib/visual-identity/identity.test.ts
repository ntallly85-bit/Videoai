import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    composeIdentityPrompt,
    identityBrandKit,
    identityNegativePrompt,
    identityReferenceImages,
    identitySeed,
} from './prompt.js';
import { resolveVisualIdentity } from './repository.js';
import type { VisualIdentityProfile } from './types.js';

function profile(overrides: Partial<VisualIdentityProfile> = {}): VisualIdentityProfile {
    return {
        id: 'visual-identity_1',
        kind: 'visual-identity',
        name: 'Host',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...overrides,
    };
}

test('composeIdentityPrompt merges base, character, brand and style deterministically', () => {
    const id = profile({
        character: { name: 'Layla', promptFragment: 'same woman, short hair', negativePrompt: 'no glasses' },
        brand: { name: 'Nova', colors: ['#1f6feb', '#0b1220'], fontFamily: 'Cairo' },
        style: { promptFragment: 'cinematic 35mm, soft rim light', negativePrompt: 'no fog' },
    });
    const first = composeIdentityPrompt('a desert at sunrise', id);
    const second = composeIdentityPrompt('a desert at sunrise', id);
    assert.equal(first, second);
    assert.match(first, /^a desert at sunrise\. character: Layla, same woman, short hair/);
    assert.match(first, /brand: Nova, palette #1f6feb #0b1220, typeface Cairo/);
    assert.match(first, /cinematic 35mm, soft rim light/);
});

test('composeIdentityPrompt is a no-op without an identity and stays bounded', () => {
    assert.equal(composeIdentityPrompt('base prompt'), 'base prompt');
    const long = composeIdentityPrompt('x'.repeat(2000));
    assert.equal(long.length, 1000);
});

test('negative prompts, seed and reference images merge from character and style', () => {
    const id = profile({
        character: { negativePrompt: 'no glasses', seed: 42, referenceImages: ['workspace/refs/a.png', 'workspace/refs/a.png'] },
        style: { negativePrompt: 'no fog', seed: 7, referenceImages: ['workspace/refs/b.png'] },
    });
    assert.equal(identityNegativePrompt(id), 'no glasses, no fog');
    assert.equal(identitySeed(id), 42);
    assert.deepEqual(identityReferenceImages(id), ['workspace/refs/a.png', 'workspace/refs/b.png']);
    assert.equal(identitySeed(profile({ style: { seed: 7 } })), 7);
    assert.equal(identityNegativePrompt(profile()), undefined);
});

test('brand kit maps the first color to the render color field', () => {
    const kit = identityBrandKit(profile({ brand: { name: 'Nova', colors: ['#1f6feb', '#0b1220'], tagline: 'Go' } }));
    assert.deepEqual(kit, { name: 'Nova', color: '#1f6feb', tagline: 'Go', logo: undefined });
    assert.equal(identityBrandKit(profile()), undefined);
});

test('resolveVisualIdentity returns undefined for missing ids instead of throwing', () => {
    assert.equal(resolveVisualIdentity(undefined), undefined);
    assert.equal(resolveVisualIdentity('does-not-exist'), undefined);
});
