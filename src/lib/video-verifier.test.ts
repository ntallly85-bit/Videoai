import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { verifyRenderedVideo } from './video-verifier';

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
