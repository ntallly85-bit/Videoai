/**
 * integrate.ts — ADVANCED: glue new timeline intelligence into existing pipeline.
 *
 * Additive only: called best-effort from pipeline/render paths inside try/catch.
 * Never throws, never blocks a render when timeline features are unavailable.
 */

import * as path from 'path';
import * as fs from 'fs';
import { compilePlanToTimeline, validateTimeline } from './timeline.js';
import { directScenes, directScenesAsync } from './director.js';
import { motionSpecFromScene } from './motion-spec.js';
import type { Plan } from '../types.js';
import { llmGateway } from '../../services/llm/index.js';
import { directorSettingsService } from '../../services/director-settings.service.js';
import { directorAnalyticsService } from '../../services/director-analytics.service.js';

export interface TimelineArtifacts {
    timeline: ReturnType<typeof compilePlanToTimeline>;
    valid: boolean;
    issues: string[];
    beats: ReturnType<typeof directScenes>;
    motions: ReturnType<typeof motionSpecFromScene>[];
    director?: {
        mode: 'ai' | 'heuristic';
        providerId?: string;
        providerName?: string;
        model?: string;
        reason?: string;
        at: string;
    };
}

/** Build timeline + director + motion artifacts from a Plan. Pure, never throws. */
export function buildTimelineArtifacts(
    plan: Plan,
    manifest: { assets: { durationSec?: number; localPath: string; audioPath?: string }[] } | null = null,
    opts: {
        fps?: number;
        width?: number;
        height?: number;
        jCutSec?: number;
        crossfadeSec?: number;
        musicPath?: string | null;
        /** Preview-only override; production runs use the saved director settings. */
        directionLanguage?: 'ar' | 'en';
    } = {},
): TimelineArtifacts | null {
    try {
        const timeline = compilePlanToTimeline(plan, manifest, opts);
        const { pass, issues } = validateTimeline(timeline);
        const texts = plan.scenes.map((s) => s.voiceoverText ?? '');
        const beats = directScenes(texts, { hookFirst: true, variablePacing: true });
        const motions = plan.scenes.map((s, i) => motionSpecFromScene(s as never, beats[i] as never, i));
        return { timeline, valid: pass, issues, beats, motions };
    } catch {
        return null;
    }
}

/** Async AI-assisted pass over the same Timeline IR. Provider failures keep deterministic beats. */
export async function buildTimelineArtifactsAsync(
    plan: Plan,
    manifest: { assets: { durationSec?: number; localPath: string; audioPath?: string }[] } | null = null,
    opts: Parameters<typeof buildTimelineArtifacts>[2] = {},
): Promise<TimelineArtifacts | null> {
    const startedAt = Date.now();
    let directionStats = { received: 0, applied: 0, invalid: 0 };
    let usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | undefined;
    try {
        const timeline = compilePlanToTimeline(plan, manifest, opts);
        const { pass, issues } = validateTimeline(timeline);
        const texts = plan.scenes.map((s) => s.voiceoverText ?? '');
        const runtime = directorSettingsService.resolve();
        const settings = opts.directionLanguage ? { ...runtime.settings, directionLanguage: opts.directionLanguage } : runtime.settings;
        let aiApplied = false;
        let aiError: string | undefined;
        const beats = await directScenesAsync(texts, {
            hookFirst: settings.hookFirst,
            variablePacing: settings.variablePacing,
            onDirectionStats: (stats) => { directionStats = { received: stats.received, applied: stats.applied, invalid: stats.invalid }; },
            llmDirection: runtime.mode === 'ai'
                ? async (sceneTexts) => {
                    try {
                        const language = settings.directionLanguage === 'en' ? 'English' : 'Arabic';
                        const response = await llmGateway.complete({
                            task: 'director-scene-direction',
                            providerId: runtime.provider.id,
                            maxTokens: 2000,
                            messages: [
                                { role: 'system', content: `You are a video director. Return JSON only: {"scenes":[{"sceneIndex":0,"beat":"hook|build|payoff|bridge","shotSize":"wide|medium|closeup|extreme-closeup","cameraMove":"static|push-in|pull-out|pan-left|pan-right|kenburns|parallax","pacingSec":4,"reasoning":"short"}]}. Write reasoning in ${language}. Include one item per scene when possible.` },
                                { role: 'user', content: JSON.stringify({ language: settings.directionLanguage, scenes: sceneTexts.map((text, sceneIndex) => ({ sceneIndex, text })) }) },
                            ],
                        });
                        usage = response.usage;
                        const raw = response.content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
                        const parsed = JSON.parse(raw) as { scenes?: unknown };
                        if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
                            throw new Error('The AI director returned no scene directions.');
                        }
                        aiApplied = true;
                        return parsed.scenes as Partial<ReturnType<typeof directScenes>[number]>[];
                    } catch (error) {
                        aiError = error instanceof Error ? error.message : String(error);
                        throw error;
                    }
                }
                : undefined,
        });
        const motions = plan.scenes.map((s, i) => motionSpecFromScene(s as never, beats[i] as never, i));
        directorAnalyticsService.record({
            at: new Date().toISOString(), durationMs: Date.now() - startedAt,
            mode: aiApplied ? 'ai' : 'heuristic',
            providerId: runtime.mode === 'ai' ? runtime.provider.id : undefined,
            providerName: runtime.mode === 'ai' ? runtime.provider.name : undefined,
            model: runtime.mode === 'ai' ? runtime.provider.model : undefined,
            sceneCount: plan.scenes.length, directionsReceived: directionStats.received,
            directionsApplied: directionStats.applied, invalidDirections: directionStats.invalid,
            fallback: runtime.mode === 'ai' && !aiApplied, error: aiApplied ? undefined : aiError,
            promptTokens: usage?.promptTokens, completionTokens: usage?.completionTokens, totalTokens: usage?.totalTokens,
        });
        return {
            timeline,
            valid: pass,
            issues,
            beats,
            motions,
            director: {
                mode: aiApplied ? 'ai' : 'heuristic',
                providerId: runtime.mode === 'ai' ? runtime.provider.id : undefined,
                providerName: runtime.mode === 'ai' ? runtime.provider.name : undefined,
                model: runtime.mode === 'ai' ? runtime.provider.model : undefined,
                reason: aiApplied ? undefined : runtime.mode === 'heuristic' ? runtime.reason : aiError,
                at: new Date().toISOString(),
            },
        };
    } catch (error) {
        directorAnalyticsService.record({
            at: new Date().toISOString(), durationMs: Date.now() - startedAt, mode: 'heuristic',
            sceneCount: plan.scenes.length, directionsReceived: directionStats.received,
            directionsApplied: directionStats.applied, invalidDirections: directionStats.invalid,
            fallback: true, error: error instanceof Error ? error.message : String(error),
        });
        return buildTimelineArtifacts(plan, manifest, opts);
    }
}

/** Persist timeline.json + director.json next to plan.json (best-effort). */
export function persistTimelineArtifacts(workspaceRoot: string, artifacts: TimelineArtifacts | null): void {
    if (!artifacts) return;
    try {
        fs.mkdirSync(workspaceRoot, { recursive: true });
        fs.writeFileSync(path.join(workspaceRoot, 'timeline.json'), JSON.stringify(artifacts.timeline, null, 2));
        fs.writeFileSync(
            path.join(workspaceRoot, 'director.json'),
            JSON.stringify(
                {
                    beats: artifacts.beats,
                    motions: artifacts.motions,
                    director: artifacts.director,
                    valid: artifacts.valid,
                    issues: artifacts.issues,
                },
                null,
                2,
            ),
        );
    } catch {
        /* ignore — observability only */
    }
}
