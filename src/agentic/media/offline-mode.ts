/**
 * offline-mode.ts — production-grade offline fallback.
 *
 * When network sources fail (rate-limited, offline, no API key), this module
 * provides a deterministic fallback path that ALWAYS produces a video using
 * bundled assets. The pipeline never wedges and never ships garbage.
 *
 * Usage: import { createOfflinePlan } and pass it to renderAgenticSlideshow
 * when the main pipeline's gate fails due to missing visuals.
 */

import * as fs from 'fs';
import * as path from 'path';
import { bundledImages, bundledVideos, bundledMusic } from './bundled-media.js';
import type { BundledAsset } from './bundled-media.js';
import type { PipelineRequest } from '../orchestrator/types.js';
import type { Plan } from '../types.js';

/**
 * Build a minimal Plan from bundled assets — enough for renderAgenticSlideshow
 * to produce a watchable video with KenBurns on static images.
 */
export function createOfflinePlan(req: PipelineRequest, script: string): Plan {
    const images = bundledImages();
    const videos = bundledVideos();
    const music = bundledMusic();

    // Parse script into scenes (one per sentence, max 5)
    const sentences = script
        .split(/[.!?]+/)
        .map(s => s.trim())
        .filter(s => s.length > 10)
        .slice(0, 5);

    if (sentences.length === 0) {
        sentences.push(req.title || 'Welcome');
    }

    const scenes = sentences.map((text, i) => {
        // Videos are the preferred offline visual; images are the fallback.
        // Both pools can legitimately be empty on a trimmed install, so guard
        // the modulo instead of dereferencing undefined.
        const visual = videos.length > 0
            ? videos[i % videos.length].path
            : images.length > 0
                ? images[i % images.length].path
                : null;
        return {
            idx: i,
            sceneNumber: i + 1,
            voiceoverText: text,
            searchKeywords: [req.topic, req.title],
            visualPreference: videos.length > 0 ? 'video' as const : 'image' as const,
            localAsset: visual,
            durationSec: 5,
            kenBurns: true,
            kinetic: [],
            caption: '',
        };
    });

    return {
        jobId: `offline_${Date.now()}`,
        title: req.title,
        topic: req.topic,
        orientation: req.orientation ?? 'portrait',
        voice: req.voice ?? 'en-US-JennyNeural',
        scenes,
        totalDurationSec: scenes.length * 5,
        musicQuery: req.musicQuery ?? 'ambient',
    } as unknown as Plan;
}

/**
 * Get a bundled music track for offline mode, or null if music is disabled.
 */
export function getOfflineMusic(req: PipelineRequest): string | null {
    if (req.music === false) return null;
    const music = bundledMusic();
    if (music.length === 0) return null;
    return music[0].path;
}

/**
 * Check if offline mode is available (bundled assets exist).
 *
 * Videos alone are sufficient: `createOfflinePlan` prefers them and only
 * falls back to stills. Requiring images made offline mode report itself
 * unavailable on installs that ship the bundled video pack.
 */
export function isOfflineModeAvailable(): boolean {
    return bundledImages().length > 0 || bundledVideos().length > 0;
}

/**
 * Status for diagnostics/logging.
 */
export function offlineModeStatus(): {
    available: boolean;
    images: number;
    videos: number;
    music: number;
} {
    return {
        available: isOfflineModeAvailable(),
        images: bundledImages().length,
        videos: bundledVideos().length,
        music: bundledMusic().length,
    };
}

/**
 * Build bundled-asset candidates for scenes that have no visual candidate at
 * all.
 *
 * Without this, a single unresolvable scene (provider timeout, relevance
 * reject) fails gate X2/X1 and aborts the whole job even though the bundled
 * pack ships with the repo. The returned candidates flow through the normal
 * verify/decide path, so the decision report keeps their source visible.
 */
export function bundledBackfillCandidates(
    scenes: Array<{ idx: number; searchKeywords?: string[] }>,
    coveredSceneIndexes: Set<number>,
    pool: BundledAsset[],
    startCandidateIndex = 90,
): Array<{
    kind: 'video' | 'image';
    sceneIndex: number;
    candidateIndex: number;
    localPath: string;
    url: string;
    source: string;
    license: string;
    keywords: string[];
}> {
    if (pool.length === 0) return [];
    return scenes
        .filter((scene) => !coveredSceneIndexes.has(scene.idx))
        .map((scene, i) => {
            const asset = pool[i % pool.length];
            const isVideo = /\.(mp4|webm|mov|mkv)$/i.test(asset.path);
            return {
                kind: isVideo ? ('video' as const) : ('image' as const),
                sceneIndex: scene.idx,
                candidateIndex: startCandidateIndex + i,
                localPath: asset.path,
                url: `bundled://${path.basename(asset.path)}`,
                source: 'bundled-offline',
                license: 'CC0',
                keywords: scene.searchKeywords ?? [],
            };
        });
}
