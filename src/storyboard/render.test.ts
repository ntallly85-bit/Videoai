import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegPath } from '../lib/ffmpeg.js';
import { detectLocalTts, resetLocalTtsCache } from './audio/local.js';
import { compileStoryboard } from './compiler.js';
import { probeMedia } from './media.js';
import { projectPaths, readAssetIndex } from './paths.js';
import { buildConcatList, filterPath, renderStoryboardVideo } from './render.js';
import { addImage, createProject, deleteProject, getProject, updateProject } from './service.js';
import type { CompiledSceneData } from './compiler.js';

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
            /* already removed */
        }
    }
});

function photo(dir: string, name: string, size: string, color: string): Buffer {
    const file = path.join(dir, name);
    execFileSync(ffmpegPath(), ['-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${size}`, '-frames:v', '1', '-q:v', '2', file], {
        stdio: 'ignore',
    });
    return fs.readFileSync(file);
}

describe('storyboard renderer', () => {
    test('renders a captioned, faded, narrated slideshow end to end', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        resetLocalTtsCache();
        const local = detectLocalTts(true);
        const project = createProject({
            title: 'render-test',
            settings: {
                aspect: '9:16',
                quality: 'fast',
                fps: 25,
                defaultDurationSec: 2,
                motionDefault: 'zoomIn',
                transitionDefault: { type: 'fade', durationSec: 0.4 },
                captions: { enabled: true, fontSize: 40 },
            },
        });
        created.push(project.id);

        const sourceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-render-'));
        await addImage(project.id, photo(sourceDir, 'a.png', '1200x900', '0x224466'), 'a.png');
        await addImage(project.id, photo(sourceDir, 'b.png', '900x1200', '0x662244'), 'b.png');

        const current = getProject(project.id);
        const items = current.items.map((item, index) => ({
            ...item,
            durationSec: 2,
            text: index === 0 ? { content: 'مرحبا بالعالم', position: 'bottom' as const } : undefined,
            audio:
                index === 1 && local.preferred
                    ? { mode: 'tts' as const, text: 'هذا تعليق صوتي محلي قصير', provider: 'local' as const }
                    : item.audio,
        }));
        updateProject(project.id, { items });

        const refreshed = getProject(project.id);
        const assets = readAssetIndex(project.id).assets;
        const compiled = compileStoryboard(refreshed, assets);
        const sceneData: CompiledSceneData = {
            ...compiled,
            storyboard: { ...compiled.storyboard, width: 360, height: 640, captionFontSize: 24 },
        };

        const outputDir = path.join(projectPaths(project.id).dir, 'test-output');
        fs.mkdirSync(outputDir, { recursive: true });
        fs.writeFileSync(path.join(outputDir, 'scene-data.json'), JSON.stringify(sceneData, null, 2));

        const result = await renderStoryboardVideo({
            outputDir,
            options: { mode: 'storyboard', orientation: 'portrait', language: 'ar', showText: true, backgroundMusic: '' },
            shouldCancel: () => false,
        });

        assert.ok(fs.existsSync(result.outputPath), 'final MP4 must exist');
        const probe = await probeMedia(result.outputPath);
        assert.ok((probe.durationSec ?? 0) > 3, `duration should cover both scenes (got ${probe.durationSec})`);
        assert.ok((probe.durationSec ?? 0) < 15);
        assert.ok(fs.existsSync(path.join(outputDir, 'thumbnail.jpg')), 'poster must exist');

        const info = execFileSync(
            'ffprobe',
            ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', result.outputPath],
            { encoding: 'utf8' },
        ).trim();
        assert.equal(info, '360,640');

        const hasAudio = execFileSync(
            'ffprobe',
            ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', result.outputPath],
            { encoding: 'utf8' },
        ).trim();
        assert.equal(hasAudio, 'aac');

        // Ken Burns must actually move the frame: two samples cannot be identical.
        const frameA = path.join(outputDir, 'f1.png');
        const frameB = path.join(outputDir, 'f2.png');
        for (const [at, out] of [
            ['0.15', frameA],
            ['1.30', frameB],
        ]) {
            execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', at, '-i', result.outputPath, '-frames:v', '1', out], { stdio: 'ignore' });
        }
        assert.notDeepEqual(fs.readFileSync(frameA), fs.readFileSync(frameB), 'motion/progress must change pixels');

        // The renderer must have written the measured duration back for the library.
        const written = JSON.parse(fs.readFileSync(path.join(outputDir, 'scene-data.json'), 'utf8'));
        assert.ok(written.totalDuration > 3);
        assert.equal(written.renderMode, 'storyboard');
    });

    test('cancellation aborts before encoding', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const project = createProject({ title: 'cancel-test' });
        created.push(project.id);
        const sourceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-cancel-'));
        await addImage(project.id, photo(sourceDir, 'a.png', '640x480', '0x112233'), 'a.png');
        const compiled = compileStoryboard(getProject(project.id), readAssetIndex(project.id).assets);
        const outputDir = path.join(projectPaths(project.id).dir, 'cancel-output');
        fs.mkdirSync(outputDir, { recursive: true });
        fs.writeFileSync(path.join(outputDir, 'scene-data.json'), JSON.stringify(compiled));

        await assert.rejects(
            () =>
                renderStoryboardVideo({
                    outputDir,
                    options: { mode: 'storyboard', orientation: 'portrait', language: 'ar', showText: true, backgroundMusic: '' },
                    shouldCancel: () => true,
                }),
            /تم إلغاء/,
        );
    });

    test('refuses scene-data that does not belong to the storyboard mode', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-legacy-'));
        fs.writeFileSync(path.join(dir, 'scene-data.json'), JSON.stringify({ scenes: [], title: 'legacy' }));
        await assert.rejects(
            () =>
                renderStoryboardVideo({
                    outputDir: dir,
                    options: { mode: 'storyboard', orientation: 'portrait', language: 'ar', showText: true, backgroundMusic: '' },
                }),
            /لوحة القصة/,
        );
    });
});

describe('cross-platform ffmpeg arguments', () => {
    test('concat lists use forward slashes so Windows paths survive the demuxer', () => {
        const list = buildConcatList([path.join('C:', 'Users', 'me', 'seg_001.mp4')]);
        assert.ok(list.startsWith("file '"));
        assert.ok(!list.includes('\\'), list);
        assert.ok(list.endsWith("seg_001.mp4'"), list);
    });

    test('apostrophes in paths stay parseable', () => {
        const list = buildConcatList(["/tmp/a'b/seg_001.mp4"]);
        assert.equal(list, "file '/tmp/a'\\''b/seg_001.mp4'");
    });

    test('libass filter paths escape the Windows drive colon', () => {
        assert.equal(filterPath('C:\\Users\\me\\fonts'), 'C\\:/Users/me/fonts');
        assert.equal(filterPath("/tmp/it's/clip.ass"), "/tmp/it\\'s/clip.ass");
    });
});
