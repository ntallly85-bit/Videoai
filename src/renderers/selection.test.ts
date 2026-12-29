import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PhotoFfmpegRenderer } from './photo-renderer.js';
import { resolveRendererKind } from './index.js';

const ORIGINAL_RENDERER = process.env.VIDEO_RENDERER;

afterEach(() => {
    if (ORIGINAL_RENDERER === undefined) delete process.env.VIDEO_RENDERER;
    else process.env.VIDEO_RENDERER = ORIGINAL_RENDERER;
});

describe('renderer selection', () => {
    test('storyboard jobs always use the FFmpeg renderer', () => {
        process.env.VIDEO_RENDERER = 'remotion';
        assert.equal(resolveRendererKind({ mode: 'storyboard' }), 'ffmpeg');
        delete process.env.VIDEO_RENDERER;
        assert.equal(resolveRendererKind({ mode: 'storyboard' }), 'ffmpeg');
    });

    test('AI jobs keep the previous behaviour (no regression)', () => {
        process.env.VIDEO_RENDERER = 'remotion';
        assert.equal(resolveRendererKind(), 'remotion');
        assert.equal(resolveRendererKind({ mode: 'ai' }), 'remotion');
        process.env.VIDEO_RENDERER = 'ffmpeg';
        assert.equal(resolveRendererKind(), 'ffmpeg');
        assert.equal(resolveRendererKind({ mode: 'ai' }), 'ffmpeg');
    });

    test('photo renderer exposes the shared ffmpeg kind', () => {
        assert.equal(new PhotoFfmpegRenderer().kind, 'ffmpeg');
    });
});
