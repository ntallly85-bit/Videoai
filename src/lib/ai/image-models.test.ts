import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyModelId, imageModelIds, isImageModelId } from './image-models.js';

test('image generators are recognised across vendor families', () => {
    for (const id of [
        'dall-e-3',
        'gpt-image-1',
        'flux-schnell',
        'black-forest-labs/flux.1-dev',
        'stable-diffusion-xl-1024-v1',
        'sdxl-turbo',
        'imagen-3.0-generate-002',
        'seedream-3.0',
        'ideogram-v2',
        'kolors',
        'wanx2.1-t2i-turbo',
        'qwen-image',
        'nano-banana',
        'playground-v2.5',
        'recraft-v3',
        'gemini-2.5-flash-image-preview',
    ]) {
        assert.equal(classifyModelId(id), 'image-generation', id);
    }
});

test('chat and reasoning models are not image generators', () => {
    for (const id of ['gpt-4o', 'gpt-4o-mini', 'claude-3-5-sonnet-latest', 'gemini-2.0-flash', 'deepseek-reasoner', 'llama-3.3-70b-instruct']) {
        assert.equal(isImageModelId(id), false, id);
    }
});

test('vision models read images but never generate them', () => {
    for (const id of ['gpt-4-vision-preview', 'qwen2.5-vl-72b-instruct', 'llava-v1.6-34b', 'llama-3.2-11b-vision-instruct', 'gpt-4o-ocr']) {
        assert.equal(classifyModelId(id), 'vision', id);
        assert.equal(isImageModelId(id), false, id);
    }
});

test('embeddings, audio and moderation models are never image generators', () => {
    for (const id of ['text-embedding-3-large', 'whisper-1', 'tts-1', 'omni-moderation-latest']) {
        assert.equal(isImageModelId(id), false, id);
    }
});

test('imageModelIds keeps order, dedupes and drops non-generators', () => {
    assert.deepEqual(
        imageModelIds(['gpt-4o', 'flux-dev', 'flux-dev', 'qwen2.5-vl-72b', 'dall-e-3']),
        ['flux-dev', 'dall-e-3'],
    );
    assert.deepEqual(imageModelIds(undefined), []);
});
