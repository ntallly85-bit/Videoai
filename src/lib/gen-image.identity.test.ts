import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildGenPrompt, generateSceneImage } from './gen-image.js';
import type { VisualIdentityProfile } from './visual-identity/types.js';

// This test exercises provider routing with a fetch stub and dummy credentials.
process.env.NODE_ENV = 'production';

test('buildGenPrompt merges identity fragments', () => {
    const identity: VisualIdentityProfile = {
        id: 'v1',
        kind: 'visual-identity',
        name: 'Host',
        character: { promptFragment: 'same presenter, red jacket' },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const prompt = buildGenPrompt(['ocean'], 'calm narration', 'landscape', identity);
    assert.match(prompt, /ocean/);
    assert.match(prompt, /same presenter, red jacket/);
});

test('generateSceneImage routes to /images/edits when the identity has reference images', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-identity-'));
    const ref = path.join(dir, 'face.png');
    fs.writeFileSync(ref, 'PNG');
    const outDir = path.join(dir, 'out');
    const calls: string[] = [];
    const realFetch = (globalThis as any).fetch;
    (globalThis as any).fetch = async (url: any, init: any) => {
        const target = String(url);
        calls.push(target);
        if (target.includes('8188')) throw new Error('comfyui offline');
        if (target.endsWith('/images/edits')) {
            assert.ok(init?.body instanceof FormData, 'edits call must send multipart form data');
            return new Response(JSON.stringify({ data: [{ b64_json: Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(120, 1)]).toString('base64') }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ data: [{ b64_json: Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(120, 1)]).toString('base64') }] }), { status: 200 });
    };
    const previousKey = process.env.IMAGE_GEN_API_KEY;
    const previousBase = process.env.IMAGE_GEN_BASE_URL;
    process.env.IMAGE_GEN_API_KEY = 'dummy';
    process.env.IMAGE_GEN_BASE_URL = 'https://mock.local/v1';
    try {
        const identity: VisualIdentityProfile = {
            id: 'v1',
            kind: 'visual-identity',
            name: 'Host',
            character: { promptFragment: 'same face', referenceImages: [ref] },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
        };
        const out = await generateSceneImage({
            prompt: buildGenPrompt(['ocean'], 'calm', 'portrait', identity),
            outDir,
            filename: 'candidate_1.jpg',
            orientation: 'portrait',
            identity,
        });
        assert.ok(out && fs.existsSync(out), 'expected a generated file');
        assert.ok(calls.some((target) => target.endsWith('/images/edits')), `expected edits endpoint, saw: ${calls.join(', ')}`);
    } finally {
        (globalThis as any).fetch = realFetch;
        if (previousKey === undefined) delete process.env.IMAGE_GEN_API_KEY;
        else process.env.IMAGE_GEN_API_KEY = previousKey;
        if (previousBase === undefined) delete process.env.IMAGE_GEN_BASE_URL;
        else process.env.IMAGE_GEN_BASE_URL = previousBase;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
