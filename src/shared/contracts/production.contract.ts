/**
 * production.contract.ts — the shape of a production run.
 *
 * Every stage owns its own state, error and attempt count. The important
 * invariant: `voice` failing must never move `images` or `scenes` out of
 * `completed`, and the final video may be delivered with `voiceStatus`
 * `unavailable` (silent) as long as `final_validation` passes.
 */

export const PRODUCTION_STAGE_ORDER = [
    'validate',
    'analyze',
    'plan',
    'prompts',
    'images',
    'image_validation',
    'scenes',
    'voice',
    'sfx',
    'sync',
    'render',
    'final_validation',
    'publish',
] as const;

export type ProductionStageId = (typeof PRODUCTION_STAGE_ORDER)[number];

export type StageState = 'pending' | 'running' | 'completed' | 'failed' | 'unavailable' | 'skipped';

/**
 * completed → real audio exists for every narrated scene
 * partial   → audio exists for some scenes only
 * unavailable → no usable voice engine on this machine (silent delivery)
 * failed    → the engine ran but every attempt errored
 * skipped   → the run never needed voice (no narration / personal audio)
 */
export type VoiceStatus = 'completed' | 'partial' | 'unavailable' | 'failed' | 'skipped';

export interface StageRecord {
    id: ProductionStageId;
    state: StageState;
    startedAt?: number;
    endedAt?: number;
    attempts: number;
    message?: string;
    error?: string;
}

export interface ImageStageSummary {
    total: number;
    succeeded: number;
    failed: number;
}

export interface ProductionState {
    version: 1;
    jobId: string;
    updatedAt: number;
    voiceStatus: VoiceStatus;
    images: ImageStageSummary;
    stages: Record<ProductionStageId, StageRecord>;
}

export const STAGE_LABELS: Record<ProductionStageId, string> = {
    validate: 'Validate input',
    analyze: 'Analyze script',
    plan: 'Plan scenes',
    prompts: 'Generate scene prompts',
    images: 'Generate scene images',
    image_validation: 'Validate and store images',
    scenes: 'Build animated scenes',
    voice: 'Generate voiceover',
    sfx: 'Generate sound effects',
    sync: 'Synchronize audio and video',
    render: 'Render final video',
    final_validation: 'Validate final output',
    publish: 'Publish result',
};
