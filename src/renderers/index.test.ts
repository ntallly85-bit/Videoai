import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTermuxRuntime, resolveRendererKind } from './index.js';

test('VIDEO_RENDERER=ffmpeg explicitly selects FFmpeg', () => {
    const previous = process.env.VIDEO_RENDERER;
    process.env.VIDEO_RENDERER = 'ffmpeg';
    try {
        assert.equal(resolveRendererKind(), 'ffmpeg');
    } finally {
        if (previous === undefined) delete process.env.VIDEO_RENDERER;
        else process.env.VIDEO_RENDERER = previous;
    }
});

test('Termux PREFIX selects FFmpeg without loading Remotion', () => {
    const previousRenderer = process.env.VIDEO_RENDERER;
    const previousPrefix = process.env.PREFIX;
    process.env.VIDEO_RENDERER = '';
    process.env.PREFIX = '/data/data/com.termux/files/usr';
    try {
        assert.equal(isTermuxRuntime(), true);
        assert.equal(resolveRendererKind(), 'ffmpeg');
    } finally {
        if (previousRenderer === undefined) delete process.env.VIDEO_RENDERER;
        else process.env.VIDEO_RENDERER = previousRenderer;
        if (previousPrefix === undefined) delete process.env.PREFIX;
        else process.env.PREFIX = previousPrefix;
    }
});

test('non-Termux defaults to Remotion when no override is set', () => {
    const previousRenderer = process.env.VIDEO_RENDERER;
    const previousPrefix = process.env.PREFIX;
    process.env.VIDEO_RENDERER = '';
    delete process.env.PREFIX;
    try {
        if (process.platform !== 'android') {
            assert.equal(resolveRendererKind(), 'remotion');
        }
    } finally {
        if (previousRenderer === undefined) delete process.env.VIDEO_RENDERER;
        else process.env.VIDEO_RENDERER = previousRenderer;
        if (previousPrefix === undefined) delete process.env.PREFIX;
        else process.env.PREFIX = previousPrefix;
    }
});
