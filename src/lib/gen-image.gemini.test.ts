import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { generateSceneImage } from './gen-image.js';

// Proves a saved Gemini provider actually generates through its image adapter
// (generateContent), not the OpenAI images path or /chat/completions. Fetch mocked.
process.env.NODE_ENV = 'production';

const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(120, 1)]);
const PNG_B64 = PNG_BYTES.toString('base64');

function publicGemini() {
    return {
        id: 'gemini-image', name: 'Google Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com',
        model: 'gemini-2.0-flash-preview-image-generation', enabled: true, isDefault: true, priority: 1,
        credentials: [], models: [], status: 'healthy', hasApiKey: true, createdAt: '', updatedAt: '',
    } as any;
}
function recordGemini() {
    return { ...publicGemini(), credentials: [], createdAt: '', updatedAt: '' } as any;
}

test('a saved Gemini provider generates via generateContent and writes the decoded file', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gemini-image-'));
    const previousEnv = { ...process.env };
    for (const key of ['IMAGE_GEN_API_KEY', 'OPENAI_API_KEY', 'COMFYUI_URL']) delete process.env[key];

    const all = mock.method(aiProviderRepository, 'all', () => [publicGemini()]);
    const get = mock.method(aiProviderRepository, 'get', () => recordGemini());
    const secret = mock.method(aiProviderRepository, 'secret', () => 'gemini-test-key');
    const find = mock.method(aiProviderRepository, 'find', () => undefined as any);
    const recordSuccess = mock.method(aiProviderRepository, 'recordSuccess', () => undefined);
    const recordFailure = mock.method(aiProviderRepository, 'recordFailure', () => undefined);
    const excludeFor = mock.method(aiProviderRepository, 'excludeFor', () => ({}) as any);
    const update = mock.method(aiProviderRepository, 'update', () => ({}) as any);
    const urls: string[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: any) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('generativelanguage.googleapis.com') && url.includes(':generateContent')) {
            return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }] });
        }
        return new Response('unavailable', { status: 503 }); // comfyui/localhost + anything else
    });
    try {
        const out = await generateSceneImage({
            prompt: 'a lighthouse at dusk', outDir: root, filename: 'scene.png', orientation: 'square', strict: true,
        });
        assert.equal(out, path.join(root, 'scene.png'));
        assert.equal(fs.readFileSync(out, 'utf8'), PNG_BYTES.toString('utf8'));
        const geminiCall = urls.find((url) => url.includes(':generateContent'));
        assert.ok(geminiCall, 'must call the Gemini generateContent endpoint');
        assert.match(geminiCall!, /generateContent\?key=gemini-test-key$/);
        assert.ok(!urls.some((url) => url.includes('/chat/completions')), 'must never use the chat endpoint for images');
        assert.ok(!urls.some((url) => url.includes('/images/generations')), 'must not use the OpenAI images path for Gemini');
    } finally {
        fetchMock.mock.restore();
        update.mock.restore();
        excludeFor.mock.restore();
        recordFailure.mock.restore();
        recordSuccess.mock.restore();
        find.mock.restore();
        secret.mock.restore();
        get.mock.restore();
        all.mock.restore();
        process.env = previousEnv;
        fs.rmSync(root, { recursive: true, force: true });
    }
});
