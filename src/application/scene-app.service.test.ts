import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneArtifactKey } from './scene-app.service.js';

test('scene artifact key is stable and changes when editable inputs change', () => {
    const base = { voiceoverText: 'مشهد أول', localAsset: 'input/a.png', audioPath: 'audio/a.wav' };
    const first = sceneArtifactKey(base, 0, 'ffmpeg');
    const same = sceneArtifactKey({ ...base }, 0, 'ffmpeg');
    const changed = sceneArtifactKey({ ...base, voiceoverText: 'مشهد معدل' }, 0, 'ffmpeg');
    assert.deepEqual(first, same);
    assert.equal(first.sceneId, 'scene-1');
    assert.notEqual(first.scriptFingerprint, changed.scriptFingerprint);
    assert.equal(first.rendererKind, 'ffmpeg');
});
