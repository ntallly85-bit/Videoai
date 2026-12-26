import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTtsProvider } from './voice-generator.js';

test('ElevenLabs becomes the automatic default when configured and enabled', () => {
    assert.equal(resolveTtsProvider({ provider: 'edge-tts', elevenLabsEnabled: true }, '', true), 'elevenlabs');
    assert.equal(resolveTtsProvider({ provider: undefined, elevenLabsEnabled: true }, '', true), 'elevenlabs');
});

test('ElevenLabs is never auto-selected when disabled or not configured', () => {
    assert.equal(resolveTtsProvider({ provider: 'edge-tts', elevenLabsEnabled: false }, '', true), 'edge-tts');
    assert.equal(resolveTtsProvider({ provider: 'edge-tts', elevenLabsEnabled: true }, '', false), 'edge-tts');
});

test('an explicit engine selected by the user always wins (manual selection)', () => {
    assert.equal(resolveTtsProvider({ provider: 'voicebox', elevenLabsEnabled: true }, '', true), 'voicebox');
    assert.equal(resolveTtsProvider({ provider: 'xtts', elevenLabsEnabled: true }, 'elevenlabs', true), 'xtts');
    assert.equal(resolveTtsProvider({ provider: 'elevenlabs', elevenLabsEnabled: false }, '', true), 'elevenlabs');
});

test('TTS_PROVIDER env overrides the automatic default but not an explicit engine', () => {
    assert.equal(resolveTtsProvider({ provider: 'edge-tts', elevenLabsEnabled: true }, 'openai-local', true), 'openai-local');
    assert.equal(resolveTtsProvider({ provider: 'voicebox', elevenLabsEnabled: true }, 'openai-local', true), 'voicebox');
});
