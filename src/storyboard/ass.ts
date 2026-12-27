import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Minimal ASS (Advanced SubStation Alpha) writer.
 *
 * We deliberately render text through libass instead of `drawtext`: libass
 * runs HarfBuzz, which shapes Arabic correctly (drawtext does not join letters
 * or handle bidi). This is the only text path the storyboard renderer uses.
 */

export type CaptionPosition = 'bottom' | 'center' | 'top';

export interface AssCue {
    startSec: number;
    endSec: number;
    text: string;
    position?: CaptionPosition;
    fontSize?: number;
    bold?: boolean;
}

export interface AssDocumentOptions {
    width: number;
    height: number;
    fontSize: number;
    fontName?: string;
    cues: AssCue[];
}

const DEFAULT_FONT = 'Noto Naskh Arabic';

export function assFontName(): string {
    return process.env.STORYBOARD_CAPTION_FONT?.trim() || DEFAULT_FONT;
}

/** Escape text for an ASS Dialogue line (override tags start with backslash). */
export function escapeAssText(text: string): string {
    return text
        .replace(/[\\{}]/g, ' ')
        .replace(/\r\n?/g, '\n')
        .replace(/\n/g, '\\N')
        .trim();
}

export function assTime(seconds: number): string {
    const total = Math.max(0, seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = Math.floor(total % 60);
    const centis = Math.round((total - Math.floor(total)) * 100);
    const normalizedCentis = centis === 100 ? 99 : centis;
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(normalizedCentis).padStart(2, '0')}`;
}

function alignmentFor(position: CaptionPosition | undefined): number {
    if (position === 'top') return 8;
    if (position === 'center') return 5;
    return 2;
}

function marginVFor(position: CaptionPosition | undefined, height: number): number {
    if (position === 'center') return 0;
    return Math.round(height * 0.09);
}

export function buildAssDocument(options: AssDocumentOptions): string {
    const { width, height, fontSize, cues } = options;
    const font = options.fontName ?? assFontName();
    const header = [
        '[Script Info]',
        'ScriptType: v4.00+',
        `PlayResX: ${width}`,
        `PlayResY: ${height}`,
        'WrapStyle: 0',
        'ScaledBorderAndShadow: yes',
        '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        `Style: SB,${font},${fontSize},&H00FFFFFF,&H00FFFFFF,&H00101010,&H96000000,0,0,0,0,100,100,0,0,1,2.2,1.1,2,${Math.round(width * 0.06)},${Math.round(width * 0.06)},${Math.round(height * 0.09)},1`,
        '',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ];

    const events = cues
        .filter((cue) => cue.endSec > cue.startSec && cue.text.trim().length > 0)
        .map((cue) => {
            const overrides = [
                `\\an${alignmentFor(cue.position)}`,
                '\\fad(180,180)',
                cue.fontSize ? `\\fs${Math.round(cue.fontSize)}` : '',
                cue.bold ? '\\b1' : '',
                `\\q2`,
            ]
                .filter(Boolean)
                .join('');
            return `Dialogue: 0,${assTime(cue.startSec)},${assTime(cue.endSec)},SB,,0,0,${marginVFor(cue.position, height)},,{${overrides}}${escapeAssText(cue.text)}`;
        });

    return `${header.join('\n')}\n${events.join('\n')}\n`;
}

export function writeAssFile(file: string, content: string): string {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
    return file;
}

/**
 * Optional font directory so libass can find a bundled Arabic font even on
 * systems without fontconfig (Electron/Termux minimal installs).
 */
export function assFontsDir(): string | undefined {
    const configured = process.env.STORYBOARD_FONTS_DIR?.trim();
    const candidates = [configured ?? '', path.resolve(process.cwd(), 'assets', 'fonts')].filter(Boolean);
    for (const dir of candidates) {
        try {
            if (fs.existsSync(dir) && fs.readdirSync(dir).some((name) => /\.(ttf|otf)$/i.test(name))) return dir;
        } catch {
            /* keep looking */
        }
    }
    return undefined;
}
