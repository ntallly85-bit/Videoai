/**
 * production-state.ts — per-job stage bookkeeping persisted next to the job's
 * output (`<outputDir>/production.json`).
 *
 * It exists so a restarted Termux session can tell which stages already
 * succeeded: a resume reads this file and only runs what is missing instead of
 * regenerating images (or audio) that are already on disk.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
    PRODUCTION_STAGE_ORDER,
    type ProductionStageId,
    type ProductionState,
    type StageRecord,
    type StageState,
    type VoiceStatus,
} from '../../shared/contracts/production.contract.js';

export const PRODUCTION_STATE_FILE = 'production.json';

function freshStage(id: ProductionStageId): StageRecord {
    return { id, state: 'pending', attempts: 0 };
}

export function createProductionState(jobId: string): ProductionState {
    const stages = {} as Record<ProductionStageId, StageRecord>;
    for (const id of PRODUCTION_STAGE_ORDER) stages[id] = freshStage(id);

    return {
        version: 1,
        jobId,
        updatedAt: Date.now(),
        voiceStatus: 'skipped',
        images: { total: 0, succeeded: 0, failed: 0 },
        stages,
    };
}

function isStageState(value: unknown): value is StageState {
    return (
        value === 'pending' ||
        value === 'running' ||
        value === 'completed' ||
        value === 'failed' ||
        value === 'unavailable' ||
        value === 'skipped'
    );
}

/** Read a persisted state; missing or corrupt files yield a fresh state. */
export function loadProductionState(outputDir: string, jobId: string): ProductionState {
    const file = path.join(outputDir, PRODUCTION_STATE_FILE);
    const base = createProductionState(jobId);
    try {
        if (!fs.existsSync(file)) return base;
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<ProductionState>;
        if (!parsed || typeof parsed !== 'object') return base;

        const merged = base;
        for (const id of PRODUCTION_STAGE_ORDER) {
            const saved = (parsed.stages as Record<string, StageRecord> | undefined)?.[id];
            if (!saved) continue;
            merged.stages[id] = {
                id,
                state: isStageState(saved.state) ? saved.state : 'pending',
                attempts: Number(saved.attempts) || 0,
                startedAt: Number(saved.startedAt) || undefined,
                endedAt: Number(saved.endedAt) || undefined,
                message: saved.message,
                error: saved.error,
            };
        }
        if (parsed.voiceStatus) merged.voiceStatus = parsed.voiceStatus as VoiceStatus;
        if (parsed.images) {
            merged.images = {
                total: Number(parsed.images.total) || 0,
                succeeded: Number(parsed.images.succeeded) || 0,
                failed: Number(parsed.images.failed) || 0,
            };
        }
        return merged;
    } catch {
        return base;
    }
}

export function saveProductionState(outputDir: string, state: ProductionState): void {
    fs.mkdirSync(outputDir, { recursive: true });
    state.updatedAt = Date.now();
    fs.writeFileSync(path.join(outputDir, PRODUCTION_STATE_FILE), JSON.stringify(state, null, 2));
}

/** Mark a stage running and bump its attempt counter. */
export function startStage(state: ProductionState, id: ProductionStageId, message?: string): void {
    const stage = state.stages[id];
    stage.state = 'running';
    stage.attempts += 1;
    stage.startedAt = Date.now();
    stage.endedAt = undefined;
    stage.error = undefined;
    stage.message = message;
}

/** Finish a stage with a terminal state. */
export function finishStage(
    state: ProductionState,
    id: ProductionStageId,
    stateName: StageState,
    detail?: { message?: string; error?: string },
): void {
    const stage = state.stages[id];
    stage.state = stateName;
    stage.endedAt = Date.now();
    if (detail?.message !== undefined) stage.message = detail.message;
    if (detail?.error !== undefined) stage.error = detail.error;
}

/** True when a stage already reached a state that must not be repeated. */
export function stageSucceeded(state: ProductionState, id: ProductionStageId): boolean {
    return state.stages[id].state === 'completed';
}

/** Ordered snapshot for the UI: label-ready stage rows. */
export function stageRows(state: ProductionState): Array<{ id: ProductionStageId; state: StageState }> {
    return PRODUCTION_STAGE_ORDER.map((id) => ({ id, state: state.stages[id].state }));
}
