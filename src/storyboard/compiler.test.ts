import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { compileStoryboard, computeTimeline, estimateStoryboard, resolveMotion } from './compiler.js';
import {
    storyboardProjectSchema,
    storyboardSettingsSchema,
    type StoryboardAsset,
    type StoryboardItem,
    type StoryboardProject,
} from './types.js';

function settings(overrides: Record<string, unknown> = {}) {
    return storyboardSettingsSchema.parse(overrides);
}

function imageAsset(id: string, overrides: Partial<StoryboardAsset> = {}): StoryboardAsset {
    return {
        id,
        kind: 'image',
        filename: `${id}.jpg`,
        originalName: `${id}.jpg`,
        mime: 'image/jpeg',
        sizeBytes: 1234,
        sha256: `hash-${id}`,
        width: 1080,
        height: 1920,
        createdAt: new Date().toISOString(),
        ...overrides,
    };
}

function audioAsset(id: string, durationSec: number): StoryboardAsset {
    return {
        id,
        kind: 'audio',
        filename: `${id}.mp3`,
        originalName: 'voice.mp3',
        mime: 'audio/mpeg',
        sizeBytes: 4321,
        sha256: `hash-${id}`,
        durationSec,
        createdAt: new Date().toISOString(),
    };
}

function item(id: string, assetId: string, overrides: Partial<StoryboardItem> = {}): StoryboardItem {
    return {
        id,
        assetId,
        durationSec: 3,
        motion: 'auto',
        grade: 'none',
        audio: { mode: 'none' },
        ...overrides,
    };
}

function project(items: StoryboardItem[], overrides: Record<string, unknown> = {}): StoryboardProject {
    return storyboardProjectSchema.parse({
        version: 1,
        id: 'sb_0123456789abcdef',
        title: 'test',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        settings: settings(overrides),
        items,
    });
}

describe('computeTimeline', () => {
    test('crossfades overlap scenes and shrink total duration', () => {
        const timeline = computeTimeline(
            [3, 3, 3],
            [undefined, { type: 'fade', durationSec: 0.5 }, { type: 'fade', durationSec: 0.5 }],
        );
        assert.deepEqual(
            timeline.entries.map((entry) => Number(entry.startSec.toFixed(3))),
            [0, 2.5, 5],
        );
        assert.equal(Number(timeline.totalDurationSec.toFixed(3)), 8);
    });

    test('a cut never overlaps', () => {
        const timeline = computeTimeline([3, 3], [undefined, { type: 'cut', durationSec: 1 }]);
        assert.equal(timeline.entries[1].startSec, 3);
        assert.equal(timeline.totalDurationSec, 6);
    });

    test('transitions are clamped to half of the shortest neighbour', () => {
        const timeline = computeTimeline([1, 1], [undefined, { type: 'fade', durationSec: 2 }]);
        assert.equal(timeline.entries[1].transitionIn?.durationSec, 0.5);
        assert.equal(timeline.totalDurationSec, 1.5);
    });
});

describe('resolveMotion', () => {
    test('auto resolves deterministically (no randomness between runs)', () => {
        const first = resolveMotion(item('it_aaa111', 'as_1'), project([item('it_aaa111', 'as_1')]));
        const second = resolveMotion(item('it_aaa111', 'as_1'), project([item('it_aaa111', 'as_1')]));
        assert.equal(first, second);
        assert.ok(['zoomIn', 'zoomOut'].includes(first));
    });

    test('explicit motion wins over defaults', () => {
        const resolved = resolveMotion(
            item('it_bbb222', 'as_1', { motion: 'panLeft' }),
            project([item('it_bbb222', 'as_1')], { motionDefault: 'zoomOut' }),
        );
        assert.equal(resolved, 'panLeft');
    });
});

describe('compileStoryboard', () => {
    test('maps photos to the scene-data contract', () => {
        const items = [item('it_one111', 'as_one'), item('it_two222', 'as_two')];
        const compiled = compileStoryboard(project(items), [imageAsset('as_one'), imageAsset('as_two')]);
        assert.equal(compiled.renderMode, 'storyboard');
        assert.equal(compiled.orientation, 'portrait');
        assert.equal(compiled.scenes.length, 2);
        assert.equal(compiled.scenes[0].visual.type, 'image');
        assert.equal(compiled.scenes[0].visual.localPath, 'as_one.jpg');
        assert.equal(compiled.storyboard?.width, 1080);
        assert.equal(compiled.storyboard?.height, 1920);
        assert.equal(compiled.showText, true);
        assert.equal(compiled.totalDuration, 5.5);
    });

    test('uploaded narration extends the scene so it is never cut', () => {
        const items = [
            item('it_one111', 'as_one', { audio: { mode: 'file', fileAssetId: 'as_voice' } }),
        ];
        const compiled = compileStoryboard(
            project(items),
            [imageAsset('as_one'), audioAsset('as_voice', 6)]
        );
        assert.equal(compiled.scenes[0].duration, 6.25);
        assert.equal(compiled.scenes[0].audioPath, 'asset:as_voice');
        assert.equal(compiled.audioStatus, 'pending');
    });

    test('TTS narration keeps the requested duration and carries the provider', () => {
        const items = [
            item('it_one111', 'as_one', {
                audio: { mode: 'tts', text: ' مرحبا ', provider: 'elevenlabs', voice: 'voice-1' },
            }),
        ];
        const compiled = compileStoryboard(project(items), [imageAsset('as_one')]);
        assert.equal(compiled.scenes[0].duration, 3);
        assert.deepEqual(compiled.scenes[0].narration, {
            text: 'مرحبا',
            provider: 'elevenlabs',
            voice: 'voice-1',
            rate: 1,
        });
    });

    test('aspect and quality change the output geometry', () => {
        const compiled = compileStoryboard(
            project([item('it_one111', 'as_one')], { aspect: '16:9', quality: 'fast' }),
            [imageAsset('as_one')],
        );
        assert.equal(compiled.storyboard?.width, 1280);
        assert.equal(compiled.storyboard?.height, 720);
        assert.equal(compiled.orientation, 'landscape');
    });

    test('intro and outro cards add to the total duration', () => {
        const compiled = compileStoryboard(
            project([item('it_one111', 'as_one')], {
                intro: { title: 'عنوان' },
                outro: { title: 'شكرًا', durationSec: 2 },
            }),
            [imageAsset('as_one')],
        );
        assert.equal(compiled.storyboard?.intro?.durationSec, 2.5);
        assert.equal(compiled.storyboard?.outro?.durationSec, 2);
        assert.equal(compiled.totalDuration, 7.5);
    });

    test('rejects an empty storyboard', () => {
        assert.throws(() => compileStoryboard(project([]), []), /أضف صورة واحدة على الأقل/);
    });

    test('rejects a missing photo', () => {
        assert.throws(
            () => compileStoryboard(project([item('it_one111', 'as_missing')]), []),
            /غير موجودة/,
        );
    });

    test('rejects a narration file that is not an audio asset', () => {
        assert.throws(
            () =>
                compileStoryboard(
                    project([item('it_one111', 'as_one', { audio: { mode: 'file', fileAssetId: 'as_one' } })]),
                    [imageAsset('as_one')],
                ),
            /ملف التعليق الصوتي/,
        );
    });

    test('rejects empty TTS text', () => {
        assert.throws(
            () =>
                compileStoryboard(
                    project([item('it_one111', 'as_one', { audio: { mode: 'tts', text: '   ' } })]),
                    [imageAsset('as_one')],
                ),
            /اكتب نص التعليق/,
        );
    });
});

describe('estimateStoryboard', () => {
    test('returns a duration and an output-size estimate', () => {
        const estimate = estimateStoryboard(project([item('it_one111', 'as_one')]), [imageAsset('as_one')]);
        assert.equal(estimate.durationSec, 3);
        assert.equal(estimate.images, 1);
        assert.ok(estimate.estimatedOutputMB > 0);
        assert.ok(estimate.estimatedRenderSeconds > 0);
    });
});
