import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runFfmpeg, runFfmpegSync } from '../lib/ffmpeg';
import { logInfo, logWarn } from '../shared/logging/runtime-logging';
import { resolveProjectPath } from '../shared/runtime/paths';
import { listMusicFiles } from '../services/video.service';
import type { RenderContext } from '../renderers/index';
import { assFontsDir, buildAssDocument, writeAssFile } from './ass';
import { INTRO_CARD_DEFAULT_SEC, OUTRO_CARD_DEFAULT_SEC, cardDuration, computeTimeline } from './compiler';
import { assetFilePath, probeMedia } from './media';
import { projectPaths, readAssetIndex } from './paths';
import { synthesizeNarration } from './audio/providers';
import type { StoryboardAsset, StoryboardMotion, StoryboardTransition } from './types';

interface StoryboardScene {
    sceneNumber: number;
    duration: number;
    voiceoverText?: string;
    visual: { type: 'image'; localPath: string; width?: number; height?: number };
    audioPath?: string;
    narration?: { text: string; provider: 'auto' | 'local' | 'elevenlabs'; voice?: string; rate: number };
    transition: string;
    transitionDurationSec: number;
    kenBurns: StoryboardMotion;
    grade: string;
    text?: { content: string; position: 'bottom' | 'center' | 'top' };
}

interface StoryboardBlock {
    projectId: string;
    width: number;
    height: number;
    fps: number;
    quality: 'fast' | 'balanced' | 'high';
    fit: 'cover' | 'contain' | 'blur';
    captionsEnabled: boolean;
    captionFontSize: number;
    transitionSec: number;
    music: { source: 'none' | 'auto' | 'file'; file?: string; volume: number; duck: boolean };
    intro?: { title: string; subtitle?: string; durationSec: number };
    outro?: { title: string; subtitle?: string; durationSec: number };
    voice: { provider: 'auto' | 'local' | 'elevenlabs'; elevenLabsVoiceId?: string; rate: number };
}

interface StoryboardSceneData {
    scenes: StoryboardScene[];
    totalDuration?: number;
    orientation?: string;
    style?: string;
    title?: string;
    showText?: boolean;
    textConfig?: { enabled?: boolean; fontSize?: number };
    backgroundMusic?: string | null;
    musicVolume?: number;
    audioStatus?: string;
    assetNamespace?: string;
    renderMode?: string;
    storyboard?: StoryboardBlock;
}

const GRADE_FILTERS: Record<string, string> = {
    warm: 'colorbalance=rs=0.06:bs=-0.05:rm=0.02,eq=saturation=1.06:contrast=1.02',
    cool: 'colorbalance=rs=-0.05:bs=0.07,eq=saturation=1.02:contrast=1.02',
    cinematic: 'eq=contrast=1.09:saturation=0.93:brightness=-0.012,vignette=PI/5',
    vivid: 'eq=saturation=1.2:contrast=1.06',
};

function qualityProfile(quality: StoryboardBlock['quality']): { preset: string; crf: string } {
    if (quality === 'fast') return { preset: 'ultrafast', crf: '25' };
    if (quality === 'high') return { preset: 'medium', crf: '19' };
    return { preset: 'veryfast', crf: '21' };
}

/** `on` is 1-based in zoompan; keep motion deterministic and frame-count based. */
export function buildZoomExpression(motion: StoryboardMotion, frames: number, preview = false): string {
    const safeFrames = Math.max(2, frames);
    const amount = preview ? 0.06 : 0.13;
    const centreX = `(iw-iw/zoom)/2`;
    const centreY = `(ih-ih/zoom)/2`;
    const progress = `((on-1)/${safeFrames})`;
    switch (motion) {
        case 'zoomIn':
            return `zoompan=z='min(1+${amount.toFixed(3)}*${progress},${(1 + amount).toFixed(3)})':x='${centreX}':y='${centreY}':d=1:s=WIDTHxHEIGHT:fps=FPS`;
        case 'zoomOut':
            return `zoompan=z='max(${(1 + amount).toFixed(3)}-${amount.toFixed(3)}*${progress},1.0)':x='${centreX}':y='${centreY}':d=1:s=WIDTHxHEIGHT:fps=FPS`;
        case 'panLeft':
            return `zoompan=z='1.12':x='(iw-iw/zoom)*(1-${progress})':y='${centreY}':d=1:s=WIDTHxHEIGHT:fps=FPS`;
        case 'panRight':
            return `zoompan=z='1.12':x='(iw-iw/zoom)*${progress}':y='${centreY}':d=1:s=WIDTHxHEIGHT:fps=FPS`;
        default:
            return '';
    }
}

/** libass filter paths: forward slashes, with `:` and `'` escaped inside the graph. */
export function filterPath(value: string): string {
    return value.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function assFilter(assPath: string): string {
    const fontsDir = assFontsDir();
    // `fontsdir` is not quoted, so a Windows `C:` would end the filter's option list.
    const suffix = fontsDir ? `:fontsdir=${filterPath(fontsDir)}` : '';
    return `ass='${filterPath(assPath)}'${suffix}`;
}

function safeBasename(value: string): string {
    const base = path.basename(value);
    if (!base || base === '.' || base === '..' || base.includes('\0')) {
        throw new Error('اسم ملف غير صالح في لوحة القصة.');
    }
    return base;
}

function resolveAudioFile(token: string | undefined, assetsById: Map<string, StoryboardAsset>, projectId: string): string | undefined {
    if (!token) return undefined;
    if (token.startsWith('asset:')) {
        const asset = assetsById.get(token.slice('asset:'.length));
        if (!asset) return undefined;
        return assetFilePath(projectId, asset);
    }
    return undefined;
}

function runGuarded(args: string[], ctx: RenderContext, timeoutMs: number): Promise<{ code: number; stdout: Buffer }> {
    const controller = new AbortController();
    const timer = setInterval(() => {
        if (ctx.shouldCancel?.()) controller.abort();
    }, 750);
    return runFfmpeg(args, { timeoutMs, signal: controller.signal }).finally(() => clearInterval(timer));
}

function assertNotCancelled(ctx: RenderContext): void {
    if (ctx.shouldCancel?.()) throw new Error('تم إلغاء إنشاء الفيديو من لوحة القصة.');
}

interface PreparedScene {
    imagePath?: string;
    durationSec: number;
    motion: StoryboardMotion;
    grade: string;
    text?: StoryboardScene['text'];
    audioPath?: string;
    source: 'image' | 'intro' | 'outro';
    card?: { title: string; subtitle?: string };
}

function resolveImagePath(projectId: string, scene: StoryboardScene): string {
    const file = path.join(projectPaths(projectId).assetsDir, safeBasename(scene.visual.localPath));
    if (!fs.existsSync(file)) {
        throw new Error(`صورة المشهد ${scene.sceneNumber} مفقودة من المشروع.`);
    }
    return file;
}

export interface StoryboardRenderResult {
    outputPath: string;
    durationSec: number;
    segments: number;
    /** Degradations accepted to keep the render alive (e.g. no libass). */
    warnings: string[];
}

const filterCache = new Map<string, boolean>();

/**
 * ffmpeg builds differ wildly (this is the main cross-platform risk): a
 * distro/Termux build may ship without libass or xfade. Probe once instead of
 * letting a missing filter kill a 10-minute render.
 */
export function ffmpegSupportsFilter(name: string): boolean {
    if (filterCache.has(name)) return filterCache.get(name) as boolean;
    let supported = true;
    try {
        const listing = String(runFfmpegSync(['-hide_banner', '-filters'], { timeoutMs: 20000 }));
        const names = new Set(
            listing
                .split('\n')
                .map((line) => line.trim().split(/\s+/))
                .filter((parts) => parts.length >= 3 && /^[A-Z.]{2,3}$/.test(parts[0]))
                .map((parts) => parts[1]),
        );
        supported = names.has(name);
    } catch (error) {
        logWarn(`[STORYBOARD] could not list ffmpeg filters, assuming '${name}' exists:`, (error as Error).message);
    }
    filterCache.set(name, supported);
    return supported;
}

export function __resetFilterCapabilityCache(): void {
    filterCache.clear();
}

/**
 * Render a compiled storyboard. The function is self-contained on purpose: it
 * owns its temp files (projectDir/render) and never touches the AI pipeline's
 * staging folders or the shared `input/*` directories.
 */
export async function renderStoryboardVideo(ctx: RenderContext): Promise<StoryboardRenderResult> {
    const sceneDataPath = path.join(ctx.outputDir, 'scene-data.json');
    if (!fs.existsSync(sceneDataPath)) throw new Error('scene-data.json مفقود؛ لا يمكن بدء الرندر.');
    const sceneData = JSON.parse(fs.readFileSync(sceneDataPath, 'utf8')) as StoryboardSceneData;
    const block = sceneData.storyboard;
    if (sceneData.renderMode !== 'storyboard' || !block) {
        throw new Error('هذا الرندر مخصّص لمشاريع لوحة القصة فقط.');
    }

    const projectId = block.projectId;
    const paths = projectPaths(projectId);
    const assetsById = new Map(readAssetIndex(projectId).assets.map((asset) => [asset.id, asset]));
    const { width, height } = block;
    const profile = qualityProfile(block.quality);
    const totalScenes = sceneData.scenes.length;
    const progress = (percent: number, message: string) => ctx.onProgress?.(Math.max(0, Math.min(99, percent)), message);
    progress(2, 'تجهيز لوحة القصة');

    // One work directory per render: two jobs for the same project (or a
    // render racing a preview) can never delete each other's segments, and a
    // crashed run leaves no stale files behind.
    const workDir = path.join(paths.renderDir, `run_${randomBytes(4).toString('hex')}`);
    fs.mkdirSync(workDir, { recursive: true });

    // ── 1) Narration: uploads are already on disk, TTS is synthesised + cached ──
    const prepared: PreparedScene[] = [];
    const intro = block.intro;
    const outro = block.outro;
    if (intro) {
        prepared.push({
            source: 'intro',
            durationSec: cardDuration(intro.durationSec, INTRO_CARD_DEFAULT_SEC),
            motion: 'none',
            grade: 'none',
            card: { title: intro.title, subtitle: intro.subtitle },
        });
    }

    let narrationDone = 0;
    const narrationTotal = sceneData.scenes.filter((scene) => scene.audioPath || scene.narration).length;
    for (const [index, scene] of sceneData.scenes.entries()) {
        assertNotCancelled(ctx);
        let audioPath = resolveAudioFile(scene.audioPath, assetsById, projectId);
        let duration = scene.duration;
        if (audioPath) {
            const probe = await probeMedia(audioPath);
            if (probe.durationSec) duration = Math.max(duration, probe.durationSec + 0.25);
        } else if (scene.narration?.text) {
            narrationDone += 1;
            progress(
                2 + Math.round((narrationDone / Math.max(1, narrationTotal)) * 18),
                `توليد التعليق الصوتي ${narrationDone}/${narrationTotal}`,
            );
            const result = await synthesizeNarration({
                text: scene.narration.text,
                outDir: paths.audioDir,
                provider: scene.narration.provider,
                voiceId: scene.narration.voice,
                rate: scene.narration.rate,
                allowFallback: true,
            });
            if (result.fellBack) {
                logWarn(`[STORYBOARD] narration fell back to ${result.engine}: ${result.fallbackReason ?? ''}`);
            }
            audioPath = result.path;
            const probe = await probeMedia(audioPath);
            if (probe.durationSec) duration = Math.max(duration, probe.durationSec + 0.3);
        }
        prepared.push({
            source: 'image',
            imagePath: resolveImagePath(projectId, scene),
            durationSec: duration,
            motion: scene.kenBurns,
            grade: scene.grade,
            text: block.captionsEnabled ? scene.text : undefined,
            audioPath,
        });
        progress(20 + Math.round(((index + 1) / totalScenes) * 5), `تحضير المشهد ${index + 1}/${totalScenes}`);
    }

    if (outro) {
        prepared.push({
            source: 'outro',
            durationSec: cardDuration(outro.durationSec, OUTRO_CARD_DEFAULT_SEC),
            motion: 'none',
            grade: 'none',
            card: { title: outro.title, subtitle: outro.subtitle },
        });
    }

    const transitions: Array<{ type: StoryboardTransition; durationSec: number } | undefined> = prepared.map(
        (entry, index) => {
            if (index === 0) return undefined;
            if (entry.source !== 'image' || prepared[index - 1].source !== 'image') {
                return { type: 'fade' as StoryboardTransition, durationSec: Math.min(0.6, block.transitionSec || 0.5) };
            }
            const scene = sceneData.scenes[index - (intro ? 1 : 0)];
            const type = (scene?.transition ?? 'fade') as StoryboardTransition;
            return { type, durationSec: scene?.transitionDurationSec ?? block.transitionSec };
        },
    );

    const timeline = computeTimeline(
        prepared.map((entry) => entry.durationSec),
        transitions,
    );

    // ── 2) Encode one segment per scene (sequential: phone-friendly memory) ──
    const warnings: string[] = [];
    const captionsRequested =
        block.captionsEnabled &&
        (sceneData.scenes.some((scene) => Boolean(scene.text?.content)) || Boolean(intro || outro));
    if (captionsRequested && !ffmpegSupportsFilter('ass')) {
        const warning =
            'نسخة ffmpeg الحالية لا تدعم libass، لذلك أُنشئ الفيديو بدون نصوص مكتوبة. ' +
            'ثبّت ffmpeg مع libass (Termux: pkg install ffmpeg) لعرض النصوص.';
        warnings.push(warning);
        logWarn(`[STORYBOARD] ${warning}`);
    }

    const segments: string[] = [];
    for (const [index, entry] of prepared.entries()) {
        assertNotCancelled(ctx);
        const segmentPath = path.join(workDir, `seg_${String(index + 1).padStart(3, '0')}.mp4`);
        progress(
            25 + Math.round((index / prepared.length) * 50),
            `ترميز المشهد ${index + 1}/${prepared.length}`,
        );
        if (entry.source === 'image') {
            await encodeImageSegment(entry, segmentPath, block, profile, ctx);
        } else {
            await encodeCardSegment(entry, index, segmentPath, block, profile, ctx);
        }
        segments.push(segmentPath);
    }

    // ── 3) Join segments ──
    assertNotCancelled(ctx);
    progress(78, 'دمج المشاهد والانتقالات');
    const silentPath = path.join(workDir, 'silent.mp4');
    const usesCrossfade = timeline.entries.some((entry) => entry.transitionIn);
    if (usesCrossfade) {
        await crossfadeSegments(segments, timeline.entries, silentPath, block, profile, ctx);
    } else {
        await concatSegments(segments, silentPath, ctx);
    }

    // ── 4) Audio graph + final mux ──
    assertNotCancelled(ctx);
    progress(86, 'تركيب الصوت والموسيقى');
    const totalDuration = timeline.totalDurationSec;
    const outputPath = path.join(ctx.outputDir, `${safeOutputName(sceneData.title)}.mp4`);
    await muxWithAudio({
        silentPath,
        audioEntries: timeline.entries
            .map((entry, index) => ({ file: prepared[index].audioPath, startSec: entry.startSec }))
            .filter((entry): entry is { file: string; startSec: number } => Boolean(entry.file)),
        musicPath: resolveMusicPath(block),
        musicVolume: block.music.volume,
        duck: block.music.duck,
        totalDuration,
        outputPath,
        ctx,
    });

    // ── 5) Thumbnail + scene-data bookkeeping ──
    const expectedAudio = timeline.entries.some((entry, index) => Boolean(prepared[index].audioPath));
    if (expectedAudio) {
        const audioCheck = await probeMedia(outputPath);
        if (!audioCheck.hasAudio) {
            throw new Error('تم إنتاج فيديو بدون مسار صوتي رغم طلب التعليق الصوتي. لم يُعتمد الملف الناتج.');
        }
    }
    progress(95, 'إنشاء الصورة المصغّرة');
    await makePoster(outputPath, path.join(ctx.outputDir, 'thumbnail.jpg'), totalDuration, ctx);
    const finalProbe = await probeMedia(outputPath);
    const finalDuration = finalProbe.durationSec ?? totalDuration;
    sceneData.totalDuration = Number(finalDuration.toFixed(3));
    sceneData.audioStatus = prepared.some((entry) => entry.audioPath) ? 'available' : 'unavailable';
    fs.writeFileSync(sceneDataPath, JSON.stringify(sceneData, null, 2));

    try {
        fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
        /* cleanup is best effort */
    }
    progress(99, 'تم إنشاء الفيديو');
    logInfo(`[STORYBOARD] rendered ${path.basename(outputPath)} (${finalDuration.toFixed(1)}s, ${width}x${height})`);
    return { outputPath, durationSec: finalDuration, segments: segments.length, warnings };
}

function safeOutputName(title: string | undefined): string {
    const cleaned = (title ?? 'storyboard').replace(/[<>:"/\\|?*]/g, '').trim();
    return (cleaned || 'storyboard').slice(0, 60);
}

function resolveMusicPath(block: StoryboardBlock): string | undefined {
    if (block.music.source === 'none') return undefined;
    const files = listMusicFiles();
    if (block.music.source === 'file' && block.music.file) {
        const match = files.find((name) => name === path.basename(block.music.file as string));
        if (match) return resolveProjectPath('input', 'bgm', match);
        logWarn('[STORYBOARD] requested music file not found, falling back to auto');
    }
    if (files.length === 0) return undefined;
    const seed = block.projectId.split('').reduce((sum, char) => (sum + char.charCodeAt(0)) % 9973, 0);
    const pick = files[seed % files.length];
    return resolveProjectPath('input', 'bgm', pick);
}

async function encodeImageSegment(
    entry: PreparedScene,
    destination: string,
    block: StoryboardBlock,
    profile: { preset: string; crf: string },
    ctx: RenderContext,
): Promise<void> {
    const { width, height, fps } = block;
    const frames = Math.max(2, Math.round(entry.durationSec * fps));
    const motion = buildZoomExpression(entry.motion, frames)
        .replace(/WIDTH/g, String(width))
        .replace(/HEIGHT/g, String(height))
        .replace(/FPS/g, String(fps));
    const zoomed = entry.motion !== 'none' && motion.length > 0;
    const grade = GRADE_FILTERS[entry.grade] ?? '';
    const tail = [zoomed ? motion : `scale=${width}:${height}:flags=lanczos`, grade, `fps=${fps}`, 'format=yuv420p']
        .filter(Boolean)
        .join(',');

    const filters: string[] = [];
    if (block.fit === 'cover') {
        filters.push(`[0:v]${coverBase(width, height)},${tail}[vbase]`);
    } else {
        const zoomW = Math.round(width * 1.5);
        const zoomH = Math.round(height * 1.5);
        filters.push('[0:v]split=2[bgsrc][fgsrc]');
        filters.push(
            `[bgsrc]scale=${zoomW}:${zoomH}:force_original_aspect_ratio=increase,crop=${zoomW}:${zoomH},` +
                'gblur=sigma=32,eq=brightness=-0.08:saturation=0.9[bg]',
        );
        filters.push(`[fgsrc]scale=${zoomW}:${zoomH}:force_original_aspect_ratio=decrease[fg]`);
        filters.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2:format=auto,setsar=1,${tail}[vbase]`);
    }

    if (entry.text?.content && ffmpegSupportsFilter('ass')) {
        const assPath = writeAssFile(
            destination.replace(/\.mp4$/, '.ass'),
            buildAssDocument({
                width,
                height,
                fontSize: block.captionFontSize,
                cues: [
                    {
                        startSec: 0.15,
                        endSec: Math.max(0.3, entry.durationSec - 0.15),
                        text: entry.text.content,
                        position: entry.text.position,
                    },
                ],
            }),
        );
        filters.push(`[vbase]${assFilter(assPath)}[vout]`);
    } else {
        filters.push('[vbase]null[vout]');
    }

    await runGuarded(
        [
            '-y',
            '-loop', '1',
            '-framerate', String(fps),
            '-t', entry.durationSec.toFixed(3),
            '-i', entry.imagePath as string,
            '-filter_complex', filters.join(';'),
            '-map', '[vout]',
            '-t', entry.durationSec.toFixed(3),
            '-r', String(fps),
            '-c:v', 'libx264',
            '-preset', profile.preset,
            '-crf', profile.crf,
            '-pix_fmt', 'yuv420p',
            '-g', String(fps * 2),
            '-an',
            '-movflags', '+faststart',
            destination,
        ],
        ctx,
        Math.max(120000, Math.round(entry.durationSec * 30000)),
    );
}

function coverBase(width: number, height: number): string {
    const zoomW = Math.round(width * 1.5);
    const zoomH = Math.round(height * 1.5);
    return `scale=${zoomW}:${zoomH}:force_original_aspect_ratio=increase,crop=${zoomW}:${zoomH},setsar=1`;
}

async function encodeCardSegment(
    entry: PreparedScene,
    index: number,
    destination: string,
    block: StoryboardBlock,
    profile: { preset: string; crf: string },
    ctx: RenderContext,
): Promise<void> {
    const { width, height, fps } = block;
    const captionsSupported = ffmpegSupportsFilter('ass');
    const assPath = writeAssFile(
        path.join(path.dirname(destination), `card_${index}.ass`),
        buildAssDocument({
            width,
            height,
            fontSize: Math.round(block.captionFontSize * 1.25),
            cues: [
                {
                    startSec: 0.1,
                    endSec: Math.max(0.4, entry.durationSec - 0.1),
                    text: entry.card?.title ?? '',
                    position: 'center',
                    bold: true,
                },
                ...(entry.card?.subtitle
                    ? [
                          {
                              startSec: 0.1,
                              endSec: Math.max(0.4, entry.durationSec - 0.1),
                              text: entry.card.subtitle,
                              position: 'bottom' as const,
                          },
                      ]
                    : []),
            ],
        }),
    );
    await runGuarded(
        [
            '-y',
            '-f', 'lavfi',
            '-i', `color=c=0x0E1116:s=${width}x${height}:d=${entry.durationSec.toFixed(3)}:r=${fps}`,
            '-filter_complex', captionsSupported ? `[0:v]${assFilter(assPath)},format=yuv420p[vout]` : '[0:v]format=yuv420p[vout]',
            '-map', '[vout]',
            '-t', entry.durationSec.toFixed(3),
            '-r', String(fps),
            '-c:v', 'libx264',
            '-preset', profile.preset,
            '-crf', profile.crf,
            '-pix_fmt', 'yuv420p',
            '-an',
            '-movflags', '+faststart',
            destination,
        ],
        ctx,
        Math.max(60000, Math.round(entry.durationSec * 30000)),
    );
}

/** ffconcat body: posix separators (the demuxer would eat Windows backslashes). */
export function buildConcatList(segments: string[]): string {
    return segments.map((file) => `file '${path.resolve(file).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n');
}

async function concatSegments(segments: string[], destination: string, ctx: RenderContext): Promise<void> {
    const listPath = path.join(path.dirname(destination), 'list_concat.txt');
    fs.writeFileSync(listPath, buildConcatList(segments), 'utf8');
    await runGuarded(
        ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', destination],
        ctx,
        180000,
    );
}

async function crossfadeSegments(
    segments: string[],
    entries: Array<{ startSec: number; durationSec: number; transitionIn?: { type: StoryboardTransition; durationSec: number } }>,
    destination: string,
    block: StoryboardBlock,
    profile: { preset: string; crf: string },
    ctx: RenderContext,
): Promise<void> {
    const inputs = segments.flatMap((file) => ['-i', file]);
    const filters: string[] = [];
    let lastLabel = '[0:v]';
    for (let index = 1; index < segments.length; index += 1) {
        const transition = entries[index].transitionIn;
        const label = `[vx${index}]`;
        if (!transition || transition.durationSec <= 0) {
            filters.push(`${lastLabel}[${index}:v]concat=n=2:v=1:a=0${label}`);
        } else {
            const type = transition.type === 'cut' ? 'fade' : transition.type;
            filters.push(
                `${lastLabel}[${index}:v]xfade=transition=${type}:duration=${transition.durationSec.toFixed(3)}:offset=${entries[index].startSec.toFixed(3)}${label}`,
            );
        }
        lastLabel = label;
    }
    await runGuarded(
        [
            '-y',
            ...inputs,
            '-filter_complex', filters.join(';'),
            '-map', lastLabel,
            '-an',
            '-r', String(block.fps),
            '-c:v', 'libx264',
            '-preset', profile.preset,
            '-crf', profile.crf,
            '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart',
            destination,
        ],
        ctx,
        300000,
    );
}

interface MuxOptions {
    silentPath: string;
    audioEntries: Array<{ file: string; startSec: number }>;
    musicPath?: string;
    musicVolume: number;
    duck: boolean;
    totalDuration: number;
    outputPath: string;
    ctx: RenderContext;
}

async function muxWithAudio(options: MuxOptions): Promise<void> {
    const { silentPath, audioEntries, musicPath, musicVolume, duck, totalDuration, outputPath, ctx } = options;
    const inputs: string[] = ['-i', silentPath];
    const filters: string[] = [];
    let inputIndex = 1;

    const voiceLabels: string[] = [];
    for (const entry of audioEntries) {
        const label = `[voice${inputIndex}]`;
        filters.push(
            `[${inputIndex}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
                `atrim=0:${Math.max(0.1, totalDuration).toFixed(3)},adelay=${Math.round(entry.startSec * 1000)}|${Math.round(entry.startSec * 1000)}${label}`,
        );
        voiceLabels.push(label);
        inputs.push('-i', entry.file);
        inputIndex += 1;
    }

    let voiceLabel: string | undefined;
    if (voiceLabels.length === 1) {
        voiceLabel = voiceLabels[0];
    } else if (voiceLabels.length > 1) {
        filters.push(`${voiceLabels.join('')}amix=inputs=${voiceLabels.length}:normalize=0:dropout_transition=0[voice]`);
        voiceLabel = '[voice]';
    }

    let musicLabel: string | undefined;
    if (musicPath) {
        filters.push(
            `[${inputIndex}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${musicVolume.toFixed(3)},atrim=0:${Math.max(0.1, totalDuration).toFixed(3)}[music]`,
        );
        musicLabel = '[music]';
        inputs.push('-stream_loop', '-1', '-i', musicPath);
        inputIndex += 1;
    }

    if (voiceLabel && musicLabel) {
        if (duck) {
            filters.push(`${voiceLabel}asplit=2[voiceMix][voiceSide]`);
            filters.push(`[voiceSide]apad=whole_dur=${totalDuration.toFixed(3)}[voicePad]`);
            filters.push(
                `${musicLabel}[voicePad]sidechaincompress=threshold=0.02:ratio=6:attack=15:release=350[musicDucked]`,
            );
            filters.push(`[musicDucked][voiceMix]amix=inputs=2:normalize=0:dropout_transition=0[aout]`);
        } else {
            filters.push(`${voiceLabel}${musicLabel}amix=inputs=2:normalize=0:dropout_transition=0[aout]`);
        }
    } else if (voiceLabel) {
        filters.push(`${voiceLabel}apad=whole_dur=${totalDuration.toFixed(3)}[aout]`);
    } else if (musicLabel) {
        filters.push(`${musicLabel}anull[aout]`);
    } else {
        inputs.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
        filters.push(`[${inputIndex}:a]atrim=0:${Math.max(0.1, totalDuration).toFixed(3)}[aout]`);
    }

    await runGuarded(
        [
            '-y',
            ...inputs,
            '-filter_complex', filters.join(';'),
            '-map', '0:v:0',
            '-map', '[aout]',
            '-t', totalDuration.toFixed(3),
            '-c:v', 'copy',
            '-c:a', 'aac',
            '-b:a', '160k',
            '-ar', '48000',
            '-movflags', '+faststart',
            outputPath,
        ],
        ctx,
        Math.max(120000, Math.round(totalDuration * 20000)),
    );
}

async function makePoster(videoPath: string, destination: string, durationSec: number, ctx: RenderContext): Promise<void> {
    const at = Math.min(1.2, Math.max(0.1, durationSec / 3));
    try {
        await runGuarded(
            ['-y', '-ss', at.toFixed(2), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=1080:-2:flags=lanczos', '-q:v', '3', destination],
            ctx,
            60000,
        );
    } catch (error) {
        logWarn('[STORYBOARD] poster extraction failed:', (error as Error).message);
    }
}
