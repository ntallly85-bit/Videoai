import type { VisualIdentityProfile } from './types.js';

const MAX_PROMPT = 1000;
const MAX_NEGATIVE = 500;

function clean(value: string | undefined): string {
    return (value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Merge an identity into a base image prompt. Ordering is deterministic
 * (base → character → brand → style) so the same identity always produces the
 * same prompt, which matters for reproducibility and caching.
 */
export function composeIdentityPrompt(base: string, profile?: VisualIdentityProfile | null): string {
    const parts: string[] = [];
    const baseText = clean(base);
    if (baseText) parts.push(baseText);
    if (profile) {
        const character = profile.character;
        if (character) {
            const fragment = [character.name ? `character: ${clean(character.name)}` : '', clean(character.promptFragment)]
                .filter(Boolean)
                .join(', ');
            if (fragment) parts.push(fragment);
        }
        const brand = profile.brand;
        if (brand) {
            const bits = [
                brand.name ? `brand: ${clean(brand.name)}` : '',
                brand.colors?.length ? `palette ${brand.colors.map((color) => clean(color)).filter(Boolean).join(' ')}` : '',
                brand.fontFamily ? `typeface ${clean(brand.fontFamily)}` : '',
            ].filter(Boolean);
            if (bits.length) parts.push(bits.join(', '));
        }
        const styleFragment = clean(profile.style?.promptFragment);
        if (styleFragment) parts.push(styleFragment);
    }
    return parts.join('. ').replace(/\s+/g, ' ').trim().slice(0, MAX_PROMPT);
}

export function identityNegativePrompt(profile?: VisualIdentityProfile | null): string | undefined {
    const merged = [clean(profile?.character?.negativePrompt), clean(profile?.style?.negativePrompt)]
        .filter(Boolean)
        .join(', ');
    return merged ? merged.slice(0, MAX_NEGATIVE) : undefined;
}

export function identitySeed(profile?: VisualIdentityProfile | null): number | undefined {
    const seed = profile?.character?.seed ?? profile?.style?.seed;
    return typeof seed === 'number' && Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : undefined;
}

export function identityReferenceImages(profile?: VisualIdentityProfile | null): string[] {
    const refs = [...(profile?.character?.referenceImages ?? []), ...(profile?.style?.referenceImages ?? [])];
    return Array.from(new Set(refs.map((ref) => clean(ref)).filter(Boolean)));
}

/** Structural subset of the brand-kit shape consumed by the render stage. */
export function identityBrandKit(
    profile?: VisualIdentityProfile | null,
): { name?: string; logo?: string; color?: string; tagline?: string } | undefined {
    if (!profile?.brand) return undefined;
    const { name, logo, colors, tagline } = profile.brand;
    if (!name && !logo && !colors?.length && !tagline) return undefined;
    return {
        name: clean(name) || undefined,
        logo: clean(logo) || undefined,
        color: colors?.map((color) => clean(color)).find(Boolean),
        tagline: clean(tagline) || undefined,
    };
}
