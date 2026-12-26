import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { estimateUsage, getModels, getUsage, getVoices, synthesize } from './elevenlabs.js';

function withMockFetch(handler: (input: any, init?: any) => Promise<Response>, run: () => Promise<void>) {
    const oldFetch = globalThis.fetch;
    const oldKey = process.env.ELEVENLABS_API_KEY;
    const oldBase = process.env.ELEVENLABS_API_BASE_URL;
    process.env.ELEVENLABS_API_KEY = 'test-only-not-a-real-key';
    process.env.ELEVENLABS_API_BASE_URL = 'https://mock.invalid/v1';
    globalThis.fetch = handler as typeof fetch;
    return run().finally(() => {
        globalThis.fetch = oldFetch;
        if (oldKey === undefined) delete process.env.ELEVENLABS_API_KEY; else process.env.ELEVENLABS_API_KEY = oldKey;
        if (oldBase === undefined) delete process.env.ELEVENLABS_API_BASE_URL; else process.env.ELEVENLABS_API_BASE_URL = oldBase;
    });
}

test('estimateUsage counts unicode characters without making a request', () => {
    assert.deepEqual(estimateUsage('مرحبا', 1.5), { characters: 5, credits: 8 });
});

test('getVoices follows v2 pagination and exposes preview metadata', async () => withMockFetch(async (input) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/v2/voices');
    if (url.searchParams.has('next_page_token')) return Response.json({ voices: [{ voice_id: 'v2', name: 'Arabic', preview_url: 'https://preview.invalid/a.mp3' }], has_more: false });
    return Response.json({ voices: [{ voice_id: 'v1', name: 'Voice' }], has_more: true, next_page_token: 'next' });
}, async () => {
    const voices = await getVoices();
    assert.deepEqual(voices.map(v => v.voice_id), ['v1', 'v2']);
    assert.equal(voices[1].preview_url, 'https://preview.invalid/a.mp3');
}));

test('getModels returns only account models that support TTS', async () => withMockFetch(async () => Response.json([
    { model_id: 'eleven_multilingual_v2', name: 'Multi', can_do_text_to_speech: true, languages: [{ language_id: 'ar', name: 'Arabic' }] },
    { model_id: 'not-tts', name: 'Other', can_do_text_to_speech: false },
]), async () => {
    const models = await getModels();
    assert.deepEqual(models.map(m => m.model_id), ['eleven_multilingual_v2']);
    assert.equal(models[0].languages?.[0].language_id, 'ar');
}));

test('getUsage maps the account subscription response', async () => withMockFetch(async () => Response.json({ character_count: 12, character_limit: 1000, tier: 'free', currency: 'USD' }), async () => {
    assert.deepEqual(await getUsage(), { character_count: 12, character_limit: 1000, max_credit_limit_extension: undefined, tier: 'free', currency: 'USD' });
}));

test('synthesize writes mocked MP3 bytes to requested path; fetch is intercepted', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elevenlabs-mock-'));
    try {
        await withMockFetch(async (input, init) => {
            assert.match(String(input), /text-to-speech\/voice-id$/);
            const body = JSON.parse(init.body);
            assert.equal(body.model_id, 'eleven_multilingual_v2');
            return new Response(Buffer.from('mock-mp3-bytes'), { status: 200 });
        }, async () => {
            const output = path.join(dir, 'sample.mp3');
            assert.equal(await synthesize('مرحبا', { voice_id: 'voice-id', outputPath: output }), output);
            assert.equal(fs.readFileSync(output, 'utf8'), 'mock-mp3-bytes');
        });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
