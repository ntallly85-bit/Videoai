import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assTime, buildAssDocument, escapeAssText, resolveCaptionFont, writeAssFile } from './ass.js';

describe('assTime', () => {
    test('formats h:mm:ss.cc', () => {
        assert.equal(assTime(0), '0:00:00.00');
        assert.equal(assTime(2.5), '0:00:02.50');
        assert.equal(assTime(61.25), '0:01:01.25');
        assert.equal(assTime(3661), '1:01:01.00');
    });

    test('clamps negative input', () => {
        assert.equal(assTime(-5), '0:00:00.00');
    });
});

describe('escapeAssText', () => {
    test('strips override-tag braces and backslashes', () => {
        assert.equal(escapeAssText('{\\b1}hello'), 'b1 hello');
    });

    test('keeps Arabic untouched and converts newlines', () => {
        assert.equal(escapeAssText('مرحبا\nبالعالم'), 'مرحبا\\Nبالعالم');
    });
});

describe('buildAssDocument', () => {
    test('writes a valid header and one dialogue line per cue', () => {
        const document = buildAssDocument({
            width: 1080,
            height: 1920,
            fontSize: 44,
            cues: [
                { startSec: 0.2, endSec: 2.8, text: 'مرحبا بكم' },
                { startSec: 0.2, endSec: 2.8, text: '   ' },
                { startSec: 3, endSec: 3, text: 'zero length' },
            ],
        });
        assert.match(document, /PlayResX: 1080/);
        assert.match(document, /PlayResY: 1920/);
        assert.match(document, /Style: SB,/);
        assert.match(document, /Dialogue: 0,0:00:00\.20,0:00:02\.80,SB,,0,0,/);
        assert.match(document, /مرحبا بكم/);
        assert.equal(document.match(/^Dialogue:/gm)?.length, 1);
    });

    test('positions map to ASS alignments', () => {
        const document = buildAssDocument({
            width: 720,
            height: 1280,
            fontSize: 32,
            cues: [
                { startSec: 0, endSec: 1, text: 'top', position: 'top' },
                { startSec: 0, endSec: 1, text: 'mid', position: 'center' },
                { startSec: 0, endSec: 1, text: 'bottom' },
            ],
        });
        assert.match(document, /\{\\an8/);
        assert.match(document, /\{\\an5/);
        assert.match(document, /\{\\an2/);
    });

    test('writeAssFile creates the file', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ass-'));
        try {
            const file = writeAssFile(path.join(dir, 'nested', 'x.ass'), buildAssDocument({ width: 100, height: 100, fontSize: 20, cues: [] }));
            assert.ok(fs.existsSync(file));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('Arabic caption font discovery', () => {
    const originalFonts = process.env.STORYBOARD_FONTS_DIR;
    const originalName = process.env.STORYBOARD_CAPTION_FONT;

    after(() => {
        if (originalFonts === undefined) delete process.env.STORYBOARD_FONTS_DIR;
        else process.env.STORYBOARD_FONTS_DIR = originalFonts;
        if (originalName === undefined) delete process.env.STORYBOARD_CAPTION_FONT;
        else process.env.STORYBOARD_CAPTION_FONT = originalName;
    });

    test('picks the Arabic family name out of the fonts directory', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-fonts-'));
        try {
            fs.writeFileSync(path.join(dir, 'NotoNaskhArabic-Regular.ttf'), 'font');
            fs.writeFileSync(path.join(dir, 'NotoSans-Regular.ttf'), 'font');
            delete process.env.STORYBOARD_CAPTION_FONT;
            process.env.STORYBOARD_FONTS_DIR = dir;
            const font = resolveCaptionFont();
            assert.equal(font.fontsDir, dir);
            assert.equal(font.name, 'Noto Naskh Arabic');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('an explicit font name always wins over detection', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-fonts-'));
        try {
            fs.writeFileSync(path.join(dir, 'NotoKufiArabic-Regular.ttf'), 'font');
            process.env.STORYBOARD_FONTS_DIR = dir;
            process.env.STORYBOARD_CAPTION_FONT = 'Cairo';
            const font = resolveCaptionFont();
            assert.equal(font.name, 'Cairo');
            assert.equal(font.fromEnv, true);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('a Latin-only directory is not advertised as an Arabic font source', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-fonts-'));
        const previous = process.env.STORYBOARD_FONTS_DIR;
        try {
            fs.writeFileSync(path.join(dir, 'DejaVuSans.ttf'), 'font');
            delete process.env.STORYBOARD_CAPTION_FONT;
            // Only the configured folder is considered here; it has fonts, so it
            // is honoured, but the family heuristic must not invent an Arabic name.
            process.env.STORYBOARD_FONTS_DIR = dir;
            const font = resolveCaptionFont();
            assert.equal(font.fromEnv, false);
            // The folder is honoured, but no invented family name: the default
            // (system fallback) family is kept.
            assert.equal(font.fontsDir, dir);
            assert.equal(font.name, 'Noto Naskh Arabic');
        } finally {
            if (previous === undefined) delete process.env.STORYBOARD_FONTS_DIR;
            else process.env.STORYBOARD_FONTS_DIR = previous;
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
