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

    test('capabilities reflect the machine state', () => {
        const caps = narrationCapabilities();
        assert.equal(typeof caps.local.available, 'boolean');
        assert.ok(['local', 'elevenlabs', 'none'].includes(caps.recommended));
    });
});
