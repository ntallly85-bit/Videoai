/**
 * offline-mode.test.ts — the bundled pack must back every offline promise.
 *
 * These assertions exist because the pack once advertised music that was not
 * on disk, and because `getOfflineMusic` shipped with no caller: the helper
 * worked, the pipeline never asked for it, and offline renders came out silent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import {
    getOfflineMusic,
    createOfflinePlan,
    isOfflineModeAvailable,
    offlineModeStatus,
} from './offline-mode.js';
import { bundledMusic, bundledImages, bundledVideos } from './bundled-media.js';
import type { PipelineRequest } from '../orchestrator/types.js';

const req = (over: Partial<PipelineRequest> = {}) =>
    ({ title: 'T', topic: 'tests', orientation: 'portrait', ...over }) as PipelineRequest;

test('bundled music resolves to a real file on disk', () => {
    const tracks = bundledMusic();
    assert.ok(tracks.length > 0, 'the bundled pack must ship music');
    for (const track of tracks) {
        assert.ok(fs.existsSync(track.path), `missing bundled track: ${track.path}`);
        assert.ok(fs.statSync(track.path).size > 10_000, `bundled track is empty: ${track.path}`);
    }
});

test('getOfflineMusic returns a bundled track when music is allowed', () => {
    const path = getOfflineMusic(req());
    assert.ok(path, 'music should resolve');
    assert.ok(fs.existsSync(path!), `resolved path must exist: ${path}`);
});

test('getOfflineMusic returns null when music is disabled', () => {
    assert.equal(getOfflineMusic(req({ music: false })), null);
});

test('createOfflinePlan binds a bundled visual to every scene', () => {
    const plan = createOfflinePlan(req(), 'First line of narration here. Second line follows right after.');
    assert.ok(plan.scenes.length > 0, 'plan should have scenes');
    for (const scene of plan.scenes) {
        assert.ok((scene as any).localAsset, 'each scene needs a bundled visual');
        assert.ok(fs.existsSync((scene as any).localAsset), `visual missing: ${(scene as any).localAsset}`);
    }
});

test('offline status reports what is actually on disk', () => {
    const status = offlineModeStatus();
    assert.equal(status.available, isOfflineModeAvailable());
    assert.equal(status.images, bundledImages().length);
    assert.equal(status.videos, bundledVideos().length);
    assert.equal(status.music, bundledMusic().length);
    assert.ok(status.images > 0 && status.videos > 0 && status.music > 0, 'pack must be complete');
});
