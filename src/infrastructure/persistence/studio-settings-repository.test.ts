import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStudioSettings } from './studio-settings-repository.js';

test('studio audio defaults retain existing Edge-TTS behavior and enable safe ElevenLabs fallback', () => {
    const settings = normalizeStudioSettings({});
    assert.equal(settings.audio.provider, 'edge-tts');
    assert.equal(settings.audio.model, 'eleven_multilingual_v2');
    assert.equal(settings.audio.elevenLabsFallback, true);
});

test('studio settings preserve selected provider/model and voice profile per channel', () => {
    const settings = normalizeStudioSettings({
        identity: { channelId: 'channel-ar-1' },
        audio: {
            provider: 'elevenlabs', model: 'eleven_v3', elevenLabsFallback: false,
            savedVoices: [{ id: 'narrator-1', name: 'Arabic narrator', provider: 'elevenlabs', voice: 'voice-id-123', model: 'eleven_v3', channelId: 'channel-ar-1', language: 'ar', speed: 0, pitch: 0 }],
        },
    });
    assert.equal(settings.audio.provider, 'elevenlabs');
    assert.equal(settings.audio.model, 'eleven_v3');
    assert.equal(settings.audio.elevenLabsFallback, false);
    assert.equal(settings.audio.savedVoices[0].channelId, 'channel-ar-1');
    assert.equal(settings.audio.savedVoices[0].voice, 'voice-id-123');
    assert.equal(settings.audio.savedVoices[0].model, 'eleven_v3');
});
