import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegPath } from '../lib/ffmpeg.js';
import { createProject, deleteProject } from './service.js';
import {
    assetFilePath,
    assetThumbPath,
    audioExtensionFor,
    detectImageMime,
    ingestAudio,
    ingestImage,
    probeMedia,
} from './media.js';
import { projectPaths } from './paths.js';
import { STORYBOARD_LIMITS } from './types.js';

const created: string[] = [];

function ffmpegAvailable(): boolean {
    try {
        return Boolean(ffmpegPath());
    } catch {
        return false;
    }
}

after(() => {
    for (const projectId of created) {
        try {
            deleteProject(projectId);
        } catch {
            /* already gone */
        }
    }
});

function makeProject(): string {
    const project = createProject({ title: 'media-test' });
    created.push(project.id);
    return project.id;
}

describe('detectImageMime', () => {
    test('accepts JPEG, PNG and WebP magic bytes', () => {
        assert.deepEqual(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), { mime: 'image/jpeg', ext: '.jpg' });
        assert.deepEqual(
            detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
            { mime: 'image/png', ext: '.png' },
        );
        const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
        assert.deepEqual(detectImageMime(webp), { mime: 'image/webp', ext: '.webp' });
    });

    test('rejects GIF with an Arabic message', () => {
        assert.throws(() => detectImageMime(Buffer.from('GIF89a....')), /GIF/);
    });

    test('rejects iPhone HEIC with an actionable message', () => {
        const heic = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypheic'), Buffer.alloc(8)]);
        assert.throws(() => detectImageMime(heic), /HEIC/);
    });

    test('returns null for unknown payloads (e.g. an executable renamed to .jpg)', () => {
        assert.equal(detectImageMime(Buffer.from('MZ\x90\x00not-an-image')), null);
    });
});

describe('audioExtensionFor', () => {
    test('accepts the supported audio containers only', () => {
        assert.equal(audioExtensionFor('voice.MP3'), '.mp3');
        assert.equal(audioExtensionFor('clip.m4a'), '.m4a');
        assert.equal(audioExtensionFor('evil.exe'), null);
        assert.equal(audioExtensionFor('noext'), null);
    });
});

describe('ingestImage', () => {
    test('normalises, thumbnails and de-duplicates by content hash', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const projectId = makeProject();
        const source = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-src-')), 'photo.png');
        execFileSync(ffmpegPath(), ['-y', '-f', 'lavfi', '-i', 'color=c=0x336699:s=1200x900', '-frames:v', '1', source], {
            stdio: 'ignore',
        });

        const buffer = fs.readFileSync(source);
        const first = await ingestImage(projectId, buffer, 'sample.png');
        assert.equal(first.reused, false);
        assert.equal(first.asset.width, 1200);
        assert.equal(first.asset.height, 900);
        assert.ok(fs.existsSync(assetFilePath(projectId, first.asset)));
        assert.ok(fs.existsSync(assetThumbPath(projectId, first.asset)));

        const second = await ingestImage(projectId, buffer, 'sample-again.png');
        assert.equal(second.reused, true);
        assert.equal(second.asset.id, first.asset.id);

        const index = JSON.parse(fs.readFileSync(projectPaths(projectId).assetIndexFile, 'utf8'));
        assert.equal(index.assets.length, 1);
    });

    test('caps very large photos at the configured long edge', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const projectId = makeProject();
        const source = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-src-')), 'big.jpg');
        execFileSync(ffmpegPath(), ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=4000x3000', '-frames:v', '1', '-q:v', '3', source], {
            stdio: 'ignore',
        });
        const { asset } = await ingestImage(projectId, fs.readFileSync(source), 'big.jpg');
        assert.equal(Math.max(asset.width ?? 0, asset.height ?? 0), STORYBOARD_LIMITS.maxImageEdge);
    });

    test('rejects a non-image payload even with a .jpg name', async () => {
        const projectId = makeProject();
        await assert.rejects(() => ingestImage(projectId, Buffer.from('MZ-fake-binary'), 'evil.jpg'), /نوع الصورة غير مدعوم/);
    });

    test('rejects an empty file', async () => {
        const projectId = makeProject();
        await assert.rejects(() => ingestImage(projectId, Buffer.alloc(0), 'empty.jpg'), /فارغ/);
    });

    test('rejects a corrupt JPEG (valid magic bytes, unreadable data) as a 400, not a 500', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const projectId = makeProject();
        const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(4096, 0x41)]);
        await assert.rejects(() => ingestImage(projectId, corrupt, 'broken.jpg'), /ليست صورة صالحة|تعذّر قراءة/);
    });
});

describe('ingestAudio', () => {
    test('probes duration and stores the file', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const projectId = makeProject();
        const source = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-src-')), 'voice.mp3');
        execFileSync(
            ffmpegPath(),
            ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'libmp3lame', '-q:a', '5', source],
            { stdio: 'ignore' },
        );
        const { asset } = await ingestAudio(projectId, fs.readFileSync(source), 'voice.mp3');
        assert.equal(asset.kind, 'audio');
        assert.ok((asset.durationSec ?? 0) > 1.5);
        const probe = await probeMedia(assetFilePath(projectId, asset));
        assert.ok((probe.durationSec ?? 0) > 1.5);
    });

    test('rejects unsupported audio extensions', async () => {
        const projectId = makeProject();
        await assert.rejects(() => ingestAudio(projectId, Buffer.from('id3fake'), 'evil.exe'), /صيغة الصوت غير مدعومة/);
    });

    test('rejects a video renamed to .mp3 (no audio stream) instead of mixing silence', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const projectId = makeProject();
        const source = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-src-')), 'silent.mp4');
        execFileSync(ffmpegPath(), ['-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1', '-an', source], {
            stdio: 'ignore',
        });
        await assert.rejects(() => ingestAudio(projectId, fs.readFileSync(source), 'fake.mp3'), /مسار صوتي/);
    });
});
