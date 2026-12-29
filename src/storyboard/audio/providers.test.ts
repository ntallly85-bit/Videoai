import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { detectLocalTts, resetLocalTtsCache } from './local.js';
import { narrationCapabilities, synthesizeNarration } from './providers.js';

const ORIGINAL_PATH = process.env.PATH;
const ORIGINAL_ELEVEN = process.env.ELEVENLABS_API_KEY;

function tmpDir(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'sb-providers-'));
}

afterEach(() => {
    process.env.PATH = ORIGINAL_PATH;
    if (ORIGINAL_ELEVEN === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = ORIGINAL_ELEVEN;
    resetLocalTtsCache();
});

describe('narration routing', () => {
    test('auto uses a local engine and caches by content hash', async (t) => {
        const local = detectLocalTts(true);
        if (!local.preferred) {
            t.skip('no local TTS engine installed');
            return;
        }
        const dir = tmpDir();
        try {
            const first = await synthesizeNarration({ text: 'اختبار', outDir: dir });
            const second = await synthesizeNarration({ text: 'اختبار', outDir: dir });
            assert.equal(first.engine, local.preferred);
            assert.equal(first.cached, false);
            assert.equal(second.cached, true);
            assert.equal(second.path, first.path);
            assert.ok(fs.statSync(first.path).size > 2000);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('elevenlabs without a key falls back locally and reports why', async (t) => {
        const local = detectLocalTts(true);
        if (!local.preferred) {
            t.skip('no local TTS engine installed');
            return;
        }
        delete process.env.ELEVENLABS_API_KEY;
        const dir = tmpDir();
        try {
            const result = await synthesizeNarration({ text: 'اختبار احتياطي', outDir: dir, provider: 'elevenlabs' });
            assert.equal(result.fellBack, true);
            assert.match(result.fallbackReason ?? '', /ElevenLabs/);
            assert.equal(result.engine, local.preferred);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('elevenlabs without a key and no fallback surfaces a clear error', async () => {
        delete process.env.ELEVENLABS_API_KEY;
        const dir = tmpDir();
        try {
            await assert.rejects(
                () =>
                    synthesizeNarration({
                        text: 'x',
                        outDir: dir,
                        provider: 'elevenlabs',
                        allowFallback: false,
                    }),
                /ElevenLabs/,
            );
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('empty narrations are rejected before touching any engine', async () => {
        await assert.rejects(() => synthesizeNarration({ text: '   ', outDir: tmpDir() }), /فارغ/);
    });

    test('a present but broken piper falls back to espeak instead of killing the render', async (t) => {
        const espeak = detectLocalTts(true).espeak;
        if (!espeak.available) {
            t.skip('espeak is not installed in this environment');
            return;
        }
        const dir = tmpDir();
        const model = path.join(dir, 'ar_JO-kareem-medium.onnx');
        fs.writeFileSync(model, 'model');
        const broken = path.join(dir, 'piper');
        // Detected (binary + model) yet fails at runtime — the classic
        // "pip install piper-tts went wrong" case on Termux.
        fs.writeFileSync(broken, `#!${process.execPath}\nprocess.exit(1);\n`, { mode: 0o755 });
        const previousModel = process.env.STORYBOARD_PIPER_MODEL;
        try {
            // The fake piper shadows the real one, while the system espeak
            // stays reachable (that is what the fallback needs).
            process.env.PATH = `${dir}${path.delimiter}${ORIGINAL_PATH}`;
            process.env.STORYBOARD_PIPER_MODEL = model;
            delete process.env.PREFIX;
            resetLocalTtsCache();
            assert.equal(detectLocalTts(true).preferred, 'piper');

            const result = await synthesizeNarration({ text: 'تعذّر بايبر', outDir: dir });
            assert.equal(result.engine, 'espeak');
            assert.equal(result.fellBack, true);
            assert.match(result.fallbackReason ?? '', /Piper/);
            assert.ok(fs.statSync(result.path).size > 2000);
        } finally {
            if (previousModel === undefined) delete process.env.STORYBOARD_PIPER_MODEL;
            else process.env.STORYBOARD_PIPER_MODEL = previousModel;
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('no usable engine at all fails loudly instead of producing silence', async () => {
        const dir = tmpDir();
        try {
            process.env.PATH = dir;
            delete process.env.PREFIX;
            delete process.env.STORYBOARD_PIPER_MODEL;
            delete process.env.STORYBOARD_PIPER_MODEL_DIR;
            resetLocalTtsCache();
            const status = detectLocalTts(true);
            if (status.preferred) {
                // A system-wide piper/espeak was found through the fallback
                // directories; that is a valid machine state, nothing to assert.
                return;
            }
            await assert.rejects(() => synthesizeNarration({ text: 'بلا محرك', outDir: dir }), /لا يوجد محرّك صوت/);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('capabilities reflect the machine state', () => {
        const caps = narrationCapabilities();
        assert.equal(typeof caps.local.available, 'boolean');
        assert.ok(['local', 'elevenlabs', 'none'].includes(caps.recommended));
    });
});
