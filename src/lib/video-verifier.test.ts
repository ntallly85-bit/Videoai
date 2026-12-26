import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { defaultVideoProbeRunner, resolveFfprobeBinary, verifyRenderedVideo, __setVideoVerifierSpawnForTests } from './video-verifier';

function fakeProbeChild() {
    const child: any = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdout.setEncoding = () => undefined;
    child.stderr.setEncoding = () => undefined;
    child.kills = [] as string[];
    child.kill = (signal: string) => { child.kills.push(signal); return true; };
    return child;
}

test('verifyRenderedVideo validates a silent video without requiring an audio stream', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-verify-'));
    const file = path.join(dir, 'silent.mp4');
    fs.writeFileSync(file, 'non-empty fixture');
    try {
        const metadata = await verifyRenderedVideo(file, async () => JSON.stringify({
            format: { duration: '8.25', format_name: 'mov,mp4,m4a,3gp,3g2,mj2' },
            streams: [{ codec_type: 'video', codec_name: 'h264', width: 720, height: 1280 }],
        }));
        assert.deepEqual(metadata, {
            durationSeconds: 8.25,
            width: 720,
            height: 1280,
            hasAudio: false,
            videoCodec: 'h264',
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('verifyRenderedVideo rejects invalid files and probe metadata', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-verify-'));
    const file = path.join(dir, 'invalid.mp4');
    fs.writeFileSync(file, 'fixture');
    try {
        await assert.rejects(verifyRenderedVideo(file, async () => JSON.stringify({ streams: [] })), /no video stream/i);
        await assert.rejects(verifyRenderedVideo(path.join(dir, 'missing.mp4')), /does not exist/i);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('FFPROBE_BIN overrides platform and bundled FFprobe resolution', async () => {
    const child = fakeProbeChild();
    const previousBinary = process.env.FFPROBE_BIN;
    process.env.FFPROBE_BIN = '/fixture/termux/bin/ffprobe';
    let spawnedBinary = '';
    __setVideoVerifierSpawnForTests(((binary: string) => {
        spawnedBinary = binary;
        return child;
    }) as any);
    try {
        assert.equal(resolveFfprobeBinary(), '/fixture/termux/bin/ffprobe');
        const promise = defaultVideoProbeRunner('fixture.mp4');
        const probeJson = '{"format":{"duration":"1","format_name":"mp4"},"streams":[]}';
        child.stdout.emit('data', probeJson);
        child.emit('close', 0);
        assert.equal(await promise, probeJson);
        assert.equal(spawnedBinary, '/fixture/termux/bin/ffprobe');
    } finally {
        __setVideoVerifierSpawnForTests();
        if (previousBinary === undefined) delete process.env.FFPROBE_BIN;
        else process.env.FFPROBE_BIN = previousBinary;
    }
});

test('FFprobe timeout waits for the subprocess close event before rejecting', async () => {
    const child = fakeProbeChild();
    const previousTimeout = process.env.AGENTIC_FFPROBE_TIMEOUT_MS;
    process.env.AGENTIC_FFPROBE_TIMEOUT_MS = '1000';
    __setVideoVerifierSpawnForTests((() => child) as any);
    try {
        let completed = false;
        const probe = defaultVideoProbeRunner('fixture.mp4').finally(() => { completed = true; });
        await new Promise((resolve) => setTimeout(resolve, 1050));
        assert.deepEqual(child.kills, ['SIGTERM']);
        assert.equal(completed, false, 'timeout must not pretend the subprocess has exited');
        child.emit('close', null);
        await assert.rejects(probe, /timed out/i);
        assert.equal(completed, true);
    } finally {
        __setVideoVerifierSpawnForTests();
        if (previousTimeout === undefined) delete process.env.AGENTIC_FFPROBE_TIMEOUT_MS;
        else process.env.AGENTIC_FFPROBE_TIMEOUT_MS = previousTimeout;
    }
});

test('FFprobe abort waits for the subprocess close event before rejecting', async () => {
    const child = fakeProbeChild();
    const controller = new AbortController();
    __setVideoVerifierSpawnForTests((() => child) as any);
    try {
        let completed = false;
        const probe = defaultVideoProbeRunner('fixture.mp4', controller.signal).finally(() => { completed = true; });
        controller.abort();
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(child.kills, ['SIGTERM']);
        assert.equal(completed, false);
        child.emit('close', null);
        await assert.rejects(probe, /aborted/i);
        assert.equal(completed, true);
    } finally {
        __setVideoVerifierSpawnForTests();
    }
});
