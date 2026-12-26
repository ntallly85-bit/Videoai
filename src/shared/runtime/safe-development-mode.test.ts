import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateSceneImage } from '../../lib/gen-image.js';
import { generateSceneVideo } from '../../lib/gen-video.js';
import { isSafeDevelopmentMode } from './safe-development-mode.js';

test('Safe Development Mode blocks image and video providers before any network request', async () => {
    const previousEnv = { ...process.env };
    const realFetch = globalThis.fetch;
    let requests = 0;

    process.env.NODE_ENV = 'development';
    process.env.IMAGE_GEN_API_KEY = 'test-only-dummy';
    process.env.VIDEO_GEN_API_KEY = 'test-only-dummy';
    globalThis.fetch = (async () => {
        requests += 1;
        throw new Error('network access is forbidden in this test');
    }) as typeof fetch;

    try {
        assert.equal(isSafeDevelopmentMode(), true);
        await assert.rejects(
            generateSceneImage({ prompt: 'fixture scene', outDir: '/tmp/videoai-safe-mode', filename: 'scene.png', strict: true }),
            /Safe Development Mode/,
        );
        assert.equal(
            await generateSceneVideo({ prompt: 'fixture scene', outDir: '/tmp/videoai-safe-mode', filename: 'scene.mp4', orientation: 'landscape' }),
            '',
        );
        assert.equal(requests, 0, 'development mode must not issue provider HTTP requests');
    } finally {
        globalThis.fetch = realFetch;
        for (const key of Object.keys(process.env)) {
            if (!(key in previousEnv)) delete process.env[key];
        }
        for (const [key, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
