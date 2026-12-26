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

test('Safe Development Mode stays on by default and only an explicit opt-out disables it', () => {
    const previous = { ...process.env };
    const reset = () => {
        for (const key of ['NODE_ENV', 'ALLOW_MEDIA_GENERATION', 'SAFE_DEVELOPMENT_MODE']) delete process.env[key];
    };
    try {
        reset();
        assert.equal(isSafeDevelopmentMode(), true, 'unset environment must stay safe');

        process.env.NODE_ENV = 'production';
        assert.equal(isSafeDevelopmentMode(), false, 'the deployed runtime generates for real');
        reset();

        process.env.ALLOW_MEDIA_GENERATION = 'true';
        assert.equal(isSafeDevelopmentMode(), false, 'a local production run may opt in');
        process.env.ALLOW_MEDIA_GENERATION = 'TRUE';
        assert.equal(isSafeDevelopmentMode(), true, 'only the exact "true" opts in');
        reset();

        process.env.SAFE_DEVELOPMENT_MODE = 'false';
        assert.equal(isSafeDevelopmentMode(), false, 'the explicit kill switch works');
        process.env.SAFE_DEVELOPMENT_MODE = '0';
        assert.equal(isSafeDevelopmentMode(), true, 'other values keep the guard on');
    } finally {
        for (const key of Object.keys(process.env)) {
            if (!(key in previous)) delete process.env[key];
        }
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
