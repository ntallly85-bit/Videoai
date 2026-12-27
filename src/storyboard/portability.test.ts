import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { __resetFfmpegPathForTests, ffmpegPath } from '../lib/ffmpeg.js';
import { resolveFfprobeBinary } from '../lib/video-verifier.js';
import { ingestImage } from './media.js';
import { __resetFilterCapabilityCache, ffmpegSupportsFilter } from './render.js';
import { createProject, deleteProject } from './service.js';

/**
 * Termux/Android has no `ffmpeg-static` binary, so the app must work purely
 * from binaries installed in `$PREFIX/bin`. These tests reproduce that layout
 * without needing an Android device.
 */

const REAL_FFMPEG = ffmpegPath();
const REAL_FFPROBE = resolveFfprobeBinary();
const created: string[] = [];
const original = {
    PATH: process.env.PATH,
    PREFIX: process.env.PREFIX,
    FFMPEG_BIN: process.env.FFMPEG_BIN,
    FFPROBE_BIN: process.env.FFPROBE_BIN,
};

function restoreEnv(): void {
    for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    __resetFfmpegPathForTests();
}

after(() => {
    for (const projectId of created) {
        try {
            deleteProject(projectId);
        } catch {
            /* already gone */
        }
    }
    restoreEnv();
});

before(() => {
    fs.accessSync(REAL_FFMPEG, fs.constants.X_OK);
});

describe('Termux-style install (binaries only in $PREFIX/bin)', () => {
    test('resolves ffmpeg and ffprobe from PREFIX with an empty PATH', async () => {
        const prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-prefix-'));
        try {
            fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true });
            fs.symlinkSync(REAL_FFMPEG, path.join(prefix, 'bin', 'ffmpeg'));
            fs.symlinkSync(REAL_FFPROBE, path.join(prefix, 'bin', 'ffprobe'));

            process.env.PATH = '';
            process.env.PREFIX = prefix;
            delete process.env.FFMPEG_BIN;
            delete process.env.FFPROBE_BIN;
            __resetFfmpegPathForTests();

            assert.equal(ffmpegPath(), path.join(prefix, 'bin', 'ffmpeg'));
            assert.equal(resolveFfprobeBinary(), path.join(prefix, 'bin', 'ffprobe'));

            const source = path.join(prefix, 'photo.png');
            fs.writeFileSync(
                source,
                Buffer.from(
                    // 1x1 PNG, enough to exercise the real ingest path.
                    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
                    'base64',
                ),
            );
            const project = createProject({ title: 'Termux' });
            created.push(project.id);
            const { asset } = await ingestImage(project.id, fs.readFileSync(source), 'photo.png');
            assert.equal(asset.width, 1);
            assert.equal(asset.height, 1);
        } finally {
            fs.rmSync(prefix, { recursive: true, force: true });
            restoreEnv();
        }
    });

    test('never hands ffmpeg a path that does not exist', () => {
        process.env.PATH = '';
        delete process.env.PREFIX;
        delete process.env.FFMPEG_BIN;
        __resetFfmpegPathForTests();
        let resolved: string | null = null;
        try {
            resolved = ffmpegPath();
        } catch (error) {
            assert.match((error as Error).message, /ffmpeg binary not found/);
        }
        if (resolved) assert.ok(fs.existsSync(resolved), resolved);
        assert.ok(resolveFfprobeBinary().length > 0);
    });

    test('FFMPEG_BIN wins when the platform ships none (e.g. bundled binary absent)', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-bin-'));
        try {
            const fake = path.join(dir, 'ffmpeg-custom');
            fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
            process.env.FFMPEG_BIN = fake;
            __resetFfmpegPathForTests();
            assert.equal(ffmpegPath(), fake);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
            restoreEnv();
        }
    });
});

describe('ffmpeg filter probing', () => {
    test('detects real filters and reports unknown ones as missing', () => {
        __resetFilterCapabilityCache();
        assert.equal(ffmpegSupportsFilter('scale'), true);
        assert.equal(ffmpegSupportsFilter('definitely_not_a_filter_xyz'), false);
        // The capability is cached after the first probe.
        assert.equal(ffmpegSupportsFilter('scale'), true);
    });
});
