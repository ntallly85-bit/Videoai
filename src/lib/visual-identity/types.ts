/**
 * visual-identity/types.ts — a reusable visual identity (character + brand + style).
 *
 * One profile is applied to every generated image so the result keeps a stable
 * subject, palette and art direction across scenes and runs. The profile never
 * holds secrets; reference images are local file paths inside the project.
 */

export type VisualIdentityCharacter = {
    name?: string;
    /** Prompt fragment describing the recurring subject. */
    promptFragment?: string;
    negativePrompt?: string;
    /** Local reference image paths used for image-to-image conditioning. */
    referenceImages?: string[];
    /**
     * How multiple references are handed to the provider:
     * `collage` (default) merges them into one tile, `first` sends one,
     * `all` sends every readable path.
     */
    referenceStrategy?: 'collage' | 'first' | 'all';
    seed?: number;
};

export type VisualIdentityBrand = {
    name?: string;
    /** Local path to a logo (burned in at render time). */
    logo?: string;
    /** Hex colors, e.g. ['#1f6feb', '#0b1220']. */
    colors?: string[];
    tagline?: string;
    fontFamily?: string;
};

export type VisualIdentityStyle = {
    /** Prompt fragment describing the art direction (lighting, lens, medium). */
    promptFragment?: string;
    negativePrompt?: string;
    /** Color grade id understood by the style engine (e.g. 'cinematic'). */
    grade?: string;
    /** Editing preset id (e.g. 'reels', 'documentary'). */
    preset?: string;
    referenceImages?: string[];
    seed?: number;
};

export type VisualIdentityProfile = {
    id: string;
    kind: 'visual-identity';
    name: string;
    description?: string;
    character?: VisualIdentityCharacter;
    brand?: VisualIdentityBrand;
    style?: VisualIdentityStyle;
    createdAt: string;
    updatedAt: string;
    [key: string]: unknown;
};

export type VisualIdentityInput = Omit<VisualIdentityProfile, 'id' | 'kind' | 'createdAt' | 'updatedAt'>;
