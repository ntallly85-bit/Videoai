import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    binaryCandidates,
    buildEspeakArgs,
    buildPiperArgs,
    detectLocalTts,
    resetLocalTtsCache,
    synthesizeLocal,
} from './local.js';

const ORIGINAL_PATH = process.env.PATH;
const ORIGINAL_PREFIX = process.env.PREFIX;
const ORIGINAL_MODEL = process.env.STORYBOARD_PIPER_MODEL;
const ORIGINAL_MODEL_DIR = process.env.STORYBOARD_PIPER_MODEL_DIR;

afterEach(() => {
    process.env.PATH = ORIGINAL_PATH;
    if (ORIGINAL_PREFIX === undefined) delete process.env.PREFIX;
    else process.env.PREFIX = ORIGINAL_PREFIX;
    if (ORIGINAL_MODEL === undefined) delete process.env.STORYBOARD_PIPER_MODEL;
    else process.env.STORYBOARD_PIPER_MODEL = ORIGINAL_MODEL;
    if (ORIGINAL_MODEL_DIR === undefined) delete process.env.STORYBOARD_PIPER_MODEL_DIR;
    else process.env.STORYBOARD_PIPER_MODEL_DIR = ORIGINAL_MODEL_DIR;
    resetLocalTtsCache();
});

describe('local TTS argv builders', () => {
    test('piper converts rate into length-scale', () => {
        const args = buildPiperArgs('/models/ar.onnx', '/tmp/out.wav', 1);
        assert.deepEqual(args, ['--model', '/models/ar.onnx', '--output_file', '/tmp/out.wav', '--length-scale', '1.000']);
        const slower = buildPiperArgs('/models/ar.onnx', '/tmp/out.wav', 0.5);
        assert.equal(slower[slower.length - 1], '2.000');
    });

    test('espeak uses the Arabic voice and scales words-per-minute', () => {
        assert.deepEqual(buildEspeakArgs('/tmp/out.wav', 1), ['-v', 'ar', '-s', '150', '-w', '/tmp/out.wav']);
        assert.equal(buildEspeakArgs('/tmp/out.wav', 0.8)[3], '120');
    });

    test('piper supports both the classic and pip CLI output flags', () => {
        assert.ok(buildPiperArgs('/m/ar.onnx', '/tmp/o.wav').includes('--output_file'));
        assert.ok(buildPiperArgs('/m/ar.onnx', '/tmp/o.wav', 1, 'pip').includes('--output-file'));
    });

    test('Windows lookups append PATHEXT so piper.exe is found', () => {
        const candidatesWindows = binaryCandidates('C:\\tools', 'piper', 'win32', '.EXE;.CMD');
        assert.ok(candidatesWindows.includes(path.join('C:\\tools', 'piper.exe')));
        assert.ok(candidatesWindows.includes(path.join('C:\\tools', 'piper.EXE')));
        assert.deepEqual(binaryCandidates('/usr/bin', 'piper', 'linux'), [path.join('/usr/bin', 'piper')]);
    });
});

describe('engine detection', () => {
    test('locates binaries on PATH and explains what is missing', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-bin-'));
        for (const name of ['espeak-ng', 'espeak', 'piper']) {
            const file = path.join(dir, name);
            fs.writeFileSync(file, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
        }
        try {
            process.env.PATH = dir;
            delete process.env.PREFIX;
            delete process.env.STORYBOARD_PIPER_MODEL;
            delete process.env.STORYBOARD_PIPER_MODEL_DIR;
            resetLocalTtsCache();
            const status = detectLocalTts(true);
            assert.equal(status.espeak.available, true);
            assert.match(status.espeak.binary ?? '', new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
            // Piper also needs an Arabic model; without one it must say so rather than claim availability.
            if (!status.piper.available) {
                assert.match(status.piper.reason ?? '', /موديل/);
            }
            assert.equal(status.preferred, status.piper.available ? 'piper' : 'espeak');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('every unavailable engine carries a reason', () => {
        resetLocalTtsCache();
        const status = detectLocalTts(true);
        for (const engine of [status.piper, status.espeak]) {
            if (!engine.available) assert.ok((engine.reason ?? '').length > 0);
        }
        if (status.preferred === null) {
            assert.equal(status.piper.available || status.espeak.available, false);
        }
    });
});

describe('local synthesis', () => {
    test('espeak-ng produces a real WAV when installed', async (t) => {
        const status = detectLocalTts(true);
        if (!status.espeak.available) {
            t.skip('espeak-ng is not installed in this environment');
            return;
        }
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-tts-'));
        const out = path.join(dir, 'voice.wav');
        try {
            const result = await synthesizeLocal({ text: 'مرحبا بكم في استوديو الفيديو', outPath: out, engine: 'espeak' });
            assert.equal(result.engine, 'espeak');
            assert.ok(fs.statSync(out).size > 2000);
            const header = fs.readFileSync(out).subarray(0, 4).toString('latin1');
            assert.equal(header, 'RIFF');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('piper produces a real WAV when a model is installed', async (t) => {
        const status = detectLocalTts(true);
        if (!status.piper.available) {
            t.skip('piper binary or Arabic model is not installed in this environment');
            return;
        }
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-piper-'));
        const out = path.join(dir, 'voice.wav');
        try {
            const result = await synthesizeLocal({ text: 'مرحبا بكم', outPath: out, engine: 'piper' });
            assert.equal(result.engine, 'piper');
            assert.ok(fs.statSync(out).size > 2000);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('piper CLI flag mismatch is retried with --output-file', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-piper-'));
        const model = path.join(dir, 'ar_JO-kareem-medium.onnx');
        fs.writeFileSync(model, 'model');
        const fake = path.join(dir, 'piper');
        // Mimics pip's piper-tts: rejects --output_file, honours --output-file.
        const script = `#!${process.execPath}
const fs = require('fs');
const args = process.argv.slice(2);
if (args.includes('--output_file')) { console.error('unrecognized arguments: --output_file'); process.exit(2); }
const file = args[args.indexOf('--output-file') + 1];
process.stdin.resume();
process.stdin.on('end', () => { fs.writeFileSync(file, Buffer.alloc(4400, 1)); });
`;
        fs.writeFileSync(fake, script, { mode: 0o755 });
        try {
            process.env.PATH = dir;
            process.env.STORYBOARD_PIPER_MODEL = model;
            delete process.env.PREFIX;
            resetLocalTtsCache();
            const out = path.join(dir, 'voice.wav');
            const result = await synthesizeLocal({ text: 'مرحبا', outPath: out, engine: 'piper' });
            assert.equal(result.engine, 'piper');
            assert.ok(fs.statSync(out).size >= 2000);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('missing engine raises an actionable Arabic error', async () => {
        process.env.PATH = '';
        delete process.env.PREFIX;
        delete process.env.STORYBOARD_PIPER_MODEL;
        resetLocalTtsCache();
        await assert.rejects(
            () => synthesizeLocal({ text: 'x', outPath: path.join(os.tmpdir(), 'none.wav'), engine: 'espeak' }),
            /eSpeak غير متاح/,
        );
    });
});
