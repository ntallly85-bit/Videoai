/**
 * End-to-end routing tests for provider-backed image generation.
 *
 * The provider repository is replaced with an in-memory double so the tests
 * exercise the real `generateSceneImage` path (adapter resolution, identity
 * collage, file persistence) without touching workspace storage.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';
import sharp from 'sharp';
import { resetGenericAdapterCache, type GenericImageAdapterSpec } from './ai/image-providers/generic-http.js';
import type { VisualIdentityProfile } from './visual-identity/types.js';

// Provider HTTP is fully stubbed by mockFetch in this test file.
process.env.NODE_ENV = 'production';

type FakeRecord = {
    id: string;
    name: string;
    kind: string;
    baseUrl: string;
    model: string;
    enabled: boolean;
    credentials: unknown[];
    imageAdapter?: GenericImageAdapterSpec;
};

const records = new Map<string, FakeRecord>();
const canMock = typeof mock.module === 'function';

if (canMock) {
    mock.module('../infrastructure/persistence/ai-provider-repository.js', {
        namedExports: {
            aiProviderRepository: {
                get(id: string) {
                    const record = records.get(id);
                    if (!record) throw new Error('AI provider not found.');
                    return record;
                },
                secret() {
                    return 'key-1';
                },
                all() {
                    return [...records.values()];
                },
                find(id: string) {
                    return records.get(id);
                },
                recordSuccess() {},
                recordFailure() {},
                excludeFor() {
                    return {};
                },
                update() {
                    return {};
                },
            },
        },
    });
}

let genModule: Promise<typeof import('./gen-image.js')> | null = null;

/** Import after `mock.module` is registered (module scope, before any test runs). */
function loadGen(): Promise<typeof import('./gen-image.js')> {
    genModule ??= import('./gen-image.js');
    return genModule;
}

function addRecord(record: Partial<FakeRecord> & { id: string; kind: string }): string {
    records.set(record.id, {
        name: record.name ?? record.id,
        baseUrl: record.baseUrl ?? 'https://api.example.com',
        model: record.model ?? 'model-1',
        enabled: record.enabled ?? true,
        credentials: [{ id: 'c1' }],
        ...record,
    } as FakeRecord);
    return record.id;
}

function mockFetch(responder: (url: string, init: any) => Response | Promise<Response>): { calls: { url: string; init: any }[]; restore: () => void } {
    const real = (globalThis as any).fetch;
    const calls: { url: string; init: any }[] = [];
    (globalThis as any).fetch = async (url: any, init: any) => {
        const target = String(url);
        if (target.includes('8188')) throw new Error('comfyui offline');
        calls.push({ url: target, init });
        return responder(target, init);
    };
    return { calls, restore: () => { (globalThis as any).fetch = real; } };
}

const options = (dir: string, providerId: string, extra: Record<string, unknown> = {}) => ({
    prompt: 'a lighthouse at dusk',
    outDir: path.join(dir, 'out'),
    filename: 'scene_1.png',
    orientation: 'portrait' as const,
    providerId,
    ...extra,
});

test('a built-in adapter writes the returned image bytes to disk', { skip: !canMock }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-custom-'));
    const providerId = addRecord({ id: 'p_stability', kind: 'stability', baseUrl: 'https://api.stability.ai', model: 'sd3.5-large' });
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 4, g: 3, b: 2 } } }).png().toBuffer();
    const mock_ = mockFetch(() => new Response(new Uint8Array(png), { status: 200, headers: { 'content-type': 'image/png' } }));
    try {
        const { generateSceneImage } = await loadGen();
        const out = await generateSceneImage(options(dir, providerId));
        assert.equal(out, path.join(dir, 'out', 'scene_1.png'));
        assert.deepEqual([...fs.readFileSync(out)], [...png]);
        assert.equal(mock_.calls[0].url, 'https://api.stability.ai/v2beta/stable-image/generate/sd3');
    } finally {
        mock_.restore();
        fs.rmSync(dir, { recursive: true, force: true });
        records.delete(providerId);
    }
});

test('an unknown kind with a provider-supplied adapter generates instead of falling back', { skip: !canMock }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-spec-'));
    const providerId = addRecord({
        id: 'p_brandnew',
        kind: 'brand-new-vendor',
        baseUrl: 'https://api.brand-new.test',
        imageAdapter: {
            request: { path: '/v2/generate', headers: { Authorization: 'Bearer {{apiKey}}' }, body: { prompt: '{{prompt}}', w: '{{width}}' } },
            response: { urlPath: 'result.image' },
        },
    });
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer();
    const mock_ = mockFetch((url) => (
        url === 'https://cdn.brand-new.test/a.png'
            ? new Response(new Uint8Array(png), { status: 200, headers: { 'content-type': 'image/png' } })
            : new Response(JSON.stringify({ result: { image: 'https://cdn.brand-new.test/a.png' } }), { status: 200 })
    ));
    try {
        const { generateSceneImage } = await loadGen();
        const out = await generateSceneImage(options(dir, providerId));
        assert.equal(out, path.join(dir, 'out', 'scene_1.png'));
        assert.deepEqual([...fs.readFileSync(out)], [...png]);
        const body = JSON.parse(mock_.calls[0].init.body);
        assert.equal(body.prompt, 'a lighthouse at dusk');
        assert.equal(body.w, 768);
    } finally {
        mock_.restore();
        fs.rmSync(dir, { recursive: true, force: true });
        records.delete(providerId);
    }
});

test('an env-registered adapter works for a kind missing from the catalog', { skip: !canMock }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-env-'));
    const previous = process.env.IMAGE_ADAPTERS_JSON;
    process.env.IMAGE_ADAPTERS_JSON = JSON.stringify({
        'env-vendor': { request: { path: '/env/generate' }, response: { b64Path: 'b64' } },
    });
    resetGenericAdapterCache();
    const providerId = addRecord({ id: 'p_env', kind: 'env-vendor', baseUrl: 'https://env.test' });
    const envPng = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 9, g: 8, b: 7 } } }).png().toBuffer();
    const mock_ = mockFetch(() => new Response(JSON.stringify({ b64: envPng.toString('base64') }), { status: 200 }));
    try {
        const { generateSceneImage } = await loadGen();
        const out = await generateSceneImage(options(dir, providerId));
        assert.deepEqual([...fs.readFileSync(out)], [...envPng]);
        assert.equal(mock_.calls[0].url, 'https://env.test/env/generate');
    } finally {
        mock_.restore();
        if (previous === undefined) delete process.env.IMAGE_ADAPTERS_JSON;
        else process.env.IMAGE_ADAPTERS_JSON = previous;
        resetGenericAdapterCache();
        fs.rmSync(dir, { recursive: true, force: true });
        records.delete(providerId);
    }
});

test('identity references are merged into one collage before reaching the vendor', { skip: !canMock }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-collage-'));
    const refA = path.join(dir, 'face.png');
    const refB = path.join(dir, 'outfit.png');
    await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 10, b: 10 } } }).png().toFile(refA);
    await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 200, b: 10 } } }).png().toFile(refB);
    const identity: VisualIdentityProfile = {
        id: 'v1',
        kind: 'visual-identity',
        name: 'Host',
        character: { name: 'Mona', promptFragment: 'same presenter', referenceImages: [refA, refB] },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const providerId = addRecord({ id: 'p_stability_refs', kind: 'stability', baseUrl: 'https://api.stability.ai', model: 'sd3.5-large' });
    const vendorPng = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 7, g: 7, b: 7 } } }).png().toBuffer();
    const mock_ = mockFetch(() => new Response(new Uint8Array(vendorPng), { status: 200, headers: { 'content-type': 'image/png' } }));
    try {
        const { generateSceneImage } = await loadGen();
        const out = await generateSceneImage(options(dir, providerId, { identity }));
        assert.equal(out, path.join(dir, 'out', 'scene_1.png'));
        const form = mock_.calls[0].init.body as FormData;
        assert.ok(form instanceof FormData);
        const uploaded = form.get('image');
        assert.ok(uploaded instanceof Blob, 'collage must be uploaded as a file');
        const meta = await sharp(Buffer.from(await uploaded.arrayBuffer())).metadata();
        assert.equal(meta.width, 1024);
        assert.equal(meta.height, 1024);
    } finally {
        mock_.restore();
        fs.rmSync(dir, { recursive: true, force: true });
        records.delete(providerId);
    }
});

test('a custom-protocol provider without an adapter falls back instead of throwing', { skip: !canMock }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-gen-noadapter-'));
    const providerId = addRecord({ id: 'p_music', kind: 'stability-audio', baseUrl: 'https://api.stability.ai/v2beta' });
    try {
        const { generateSceneImage } = await loadGen();
        const out = await generateSceneImage(options(dir, providerId));
        assert.equal(out, '');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        records.delete(providerId);
    }
});
