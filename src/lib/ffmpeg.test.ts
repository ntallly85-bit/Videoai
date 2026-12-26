/**
 * ffmpeg.test.ts — single-runner util contract.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ffmpegPath, ffmpegCanRun, runFfmpegSync, FfmpegError, runFfmpeg, __setFfmpegSpawnForTests, __resetFfmpegPathForTests } from './ffmpeg.js';

function fakeChild() {
    const child: any = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.pid = 12345;
    child.kills = [] as string[];
    child.kill = (signal: string) => { child.kills.push(signal); return true; };
    return child;
}

describe('ffmpeg runner', () => {
    test('FFMPEG_BIN is preferred when it points to an existing executable', () => {
        const previousBinary = process.env.FFMPEG_BIN;
        process.env.FFMPEG_BIN = process.execPath;
        __resetFfmpegPathForTests();
        try {
            assert.equal(ffmpegPath(), process.execPath);
        } finally {
            if (previousBinary === undefined) delete process.env.FFMPEG_BIN;
            else process.env.FFMPEG_BIN = previousBinary;
            __resetFfmpegPathForTests();
        }
    });

    test('injected child success resolves on close and captures stdout', async () => {
        const child = fakeChild();
        __setFfmpegSpawnForTests((() => child) as any);
        try {
            const resultPromise = runFfmpeg(['synthetic'], { timeoutMs: 1000, captureStdout: true });
            child.stdout.emit('data', Buffer.from('ok'));
            child.emit('close', 0);
            assert.deepEqual(await resultPromise, { code: 0, stdout: Buffer.from('ok') });
        } finally { __setFfmpegSpawnForTests(); }
    });

    test('timeout requests termination but does not reject before child close', async () => {
        const child = fakeChild();
        __setFfmpegSpawnForTests((() => child) as any);
        try {
            let completed = false;
            const promise = runFfmpeg(['synthetic'], { timeoutMs: 10 }).finally(() => { completed = true; });
            await new Promise((resolve) => setTimeout(resolve, 30));
            assert.deepEqual(child.kills, ['SIGTERM']);
            assert.equal(completed, false);
            child.emit('close', null);
            await assert.rejects(promise, (err: unknown) => err instanceof FfmpegError && err.message.includes('timed out'));
            assert.equal(completed, true);
        } finally { __setFfmpegSpawnForTests(); }
    });

    test('abort requests termination and waits for child close before rejecting', async () => {
        const child = fakeChild();
        const controller = new AbortController();
        __setFfmpegSpawnForTests((() => child) as any);
        try {
            let completed = false;
            const promise = runFfmpeg(['synthetic'], { timeoutMs: 1000, signal: controller.signal }).finally(() => { completed = true; });
            controller.abort();
            await new Promise((resolve) => setImmediate(resolve));
            assert.deepEqual(child.kills, ['SIGTERM']);
            assert.equal(completed, false);
            child.emit('close', null);
            await assert.rejects(promise, (err: unknown) => err instanceof FfmpegError && err.message === 'aborted');
            assert.equal(completed, true);
        } finally { __setFfmpegSpawnForTests(); }
    });

    test('ffmpegPath resolves the bundled binary', () => {
        const p = ffmpegPath();
        assert.ok(p && p.length > 0);
        assert.ok(p.includes('ffmpeg'));
    });

    test('ffmpegCanRun executes the binary (real probe)', () => {
        assert.equal(ffmpegCanRun(), true);
    });

    test('runFfmpegSync returns version output', () => {
        const out = runFfmpegSync(['-version']);
        assert.ok(Buffer.isBuffer(out));
        assert.ok(out.toString().includes('ffmpeg'));
    });

    test('invalid args reject with FfmpegError (structured, not swallowed)', async () => {
        await assert.rejects(
            async () => {
                const { runFfmpeg } = await import('./ffmpeg.js');
                await runFfmpeg(['-nonsense-flag-that-fails']);
            },
            (err: unknown) => err instanceof FfmpegError,
        );
    });
});
