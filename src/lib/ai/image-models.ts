/**
 * image-models.ts — one classifier for "can this model id generate images?".
 *
 * Routers such as FreeLLMAPI list hundreds of chat/vision models next to (or
 * instead of) image models. Matching the substring "image" is not enough: a
 * vision model reads images, it does not draw them, and a chat model never
 * does. Classification therefore requires an explicit image-family marker and
 * rejects ids that name a vision/audio/embedding modality.
 */

/** Families that are image *generators* (not editors of an input photo). */
const IMAGE_FAMILIES =
    /(?:^|[\s\-_/.:])(?:dall[\s\-_]?e|gpt[\s\-_]?image|flux|stable[\s\-_]?diffusion|sdxl|sd[\s\-_]?xl|sd[\s\-_]?\d+(?:\.\d+)?|seedream|imagen(?:\d|[.\-]|$)|kolors|wanx|playground(?:[\s\-_]?v\d)?|recraft|ideogram|midjourney|leonardo(?:[\s\-_]?(?:phoenix|ai|vision|lightning|kino))|nano[\s\-_]?banana|qwen[\s\-_]?image|gemini[\s\-_]?\d(?:\.\d)?[\s\-_]?flash[\s\-_]?image|hunyuan[\s\-_]?image|text2image|txt2img|t2i)/i;

/** Markers that name a non-generative modality, or a chat/vision model. */
const NON_GENERATIVE =
    /(?:^|[\s\-_/.:])(?:vision|vl|llava|ocr|caption(?:ing)?|embed(?:ding|dings)?|rerank|whisper|tts|audio|speech|transcri(?:be|ption)|moderation|chat|instruct|reason(?:ing)?|guard|classifier)/i;

/** Subset of NON_GENERATIVE that means "reads images" rather than "writes them". */
const VISION_MODEL = /(?:^|[\s\-_/.:])(?:vision|vl|llava|ocr|caption(?:ing)?)(?:[\s\-_/.:]|$)/i;

export type ModelModality = 'image-generation' | 'vision' | 'other';

/**
 * Classify a model id. `image-generation` means "draws an image from a prompt".
 * Vision models are reported as `vision` so callers can explain why they were
 * rejected instead of silently treating them as generators.
 */
export function classifyModelId(id: string): ModelModality {
    const value = String(id ?? '').trim();
    if (!value) return 'other';
    if (IMAGE_FAMILIES.test(value) && !NON_GENERATIVE.test(value)) return 'image-generation';
    if (VISION_MODEL.test(value)) return 'vision';
    return 'other';
}

/** True only for ids that name an image *generation* model. */
export function isImageModelId(id: string): boolean {
    return classifyModelId(id) === 'image-generation';
}

/** Pick the image-generation ids out of a model list, preserving order. */
export function imageModelIds(models: readonly string[] | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const model of models ?? []) {
        if (!isImageModelId(model)) continue;
        if (seen.has(model)) continue;
        seen.add(model);
        out.push(model);
    }
    return out;
}

/** Image models with the chat/vision/audio ids removed, for UI display. */
export function nonImageModelIds(models: readonly string[] | undefined): string[] {
    return (models ?? []).filter((model) => !isImageModelId(model));
}
