import { BadRequestError } from '../lib/errors.js';
import { parseScript } from '../lib/script-parser.js';
import { buildPlan } from '../agentic/pipeline/plan.js';
import { buildTimelineArtifactsAsync, type TimelineArtifacts } from '../agentic/timeline/integrate.js';

export type DirectorPreviewInput = {
    script: string;
    title?: string;
    orientation?: 'portrait' | 'landscape' | 'square';
    language?: 'ar' | 'en';
    jCutSec?: number;
    crossfadeSec?: number;
};

export type DirectorPreviewResult = {
    plan: {
        title: string;
        orientation: 'portrait' | 'landscape' | 'square';
        sceneCount: number;
        totalDurationSec: number;
        scenes: { sceneNumber: number; voiceoverText: string; searchKeywords: string[]; durationSec: number }[];
    };
    timeline: { valid: boolean; issues: string[]; durationSec: number; trackCount: number };
    director: NonNullable<TimelineArtifacts['director']>;
    beats: TimelineArtifacts['beats'];
    motions: TimelineArtifacts['motions'];
};

const VOICE_BY_LANGUAGE = {
    ar: 'ar-SA-ZariyahNeural',
    en: 'en-US-JennyNeural',
};

export class DirectorPreviewService {
    async preview(input: DirectorPreviewInput): Promise<DirectorPreviewResult> {
        const plan = await buildPlan(
            input.script,
            {
                jobId: 'director_preview',
                title: input.title?.trim() || 'معاينة المخرج',
                orientation: input.orientation ?? 'portrait',
                voice: VOICE_BY_LANGUAGE[input.language ?? 'ar'],
                musicQuery: 'ambient lofi',
            },
            parseScript,
        );
        if (plan.scenes.length === 0) {
            throw new BadRequestError('The script did not produce any scenes.');
        }
        const artifacts = await buildTimelineArtifactsAsync(plan, null, {
            jCutSec: input.jCutSec ?? 0.4,
            crossfadeSec: input.crossfadeSec ?? 0.5,
            directionLanguage: input.language ?? 'ar',
        });
        if (!artifacts) {
            throw new BadRequestError('The timeline could not be compiled from this script.');
        }
        return {
            plan: {
                title: plan.title,
                orientation: plan.orientation,
                sceneCount: plan.scenes.length,
                totalDurationSec: plan.totalDurationSec,
                scenes: plan.scenes.map((scene) => ({
                    sceneNumber: scene.sceneNumber,
                    voiceoverText: scene.voiceoverText,
                    searchKeywords: scene.searchKeywords,
                    durationSec: scene.durationSec,
                })),
            },
            timeline: {
                valid: artifacts.valid,
                issues: artifacts.issues,
                durationSec: artifacts.timeline.durationSec,
                trackCount: artifacts.timeline.tracks.length,
            },
            director: artifacts.director ?? {
                mode: 'heuristic',
                reason: 'No director metadata was produced.',
                at: new Date().toISOString(),
            },
            beats: artifacts.beats,
            motions: artifacts.motions,
        };
    }
}

export const directorPreviewService = new DirectorPreviewService();
