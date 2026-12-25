/**
 * voice-stage.service.ts — voiceover as an independent, non-fatal stage.
 *
 * Contract: this function NEVER throws. A missing engine, a dead provider, a
 * timeout or a half-finished batch all come back as data. The caller keeps its
 * images and its scenes and decides whether to deliver a silent video.
 */
import { generateVoiceovers } from '../../lib/voice-generator.js';
import { getVoiceEngineStatus } from '../../lib/voice-engine.js';
import type { Scene } from '../../lib/script-parser.js';
import type { AudioResult, VoiceConfig, VoiceEngineStatus } from '../../lib/voice-types.js';
import type { VoiceStatus } from '../../shared/contracts/production.contract.js';

export interface VoiceStageDeps {
    /** Capability probe; injectable so the stage can be exercised on any host. */
    engineStatus?: () => VoiceEngineStatus;
    /** Synthesis entry point; defaults to the real Edge-TTS/Ollama pipeline. */
    generate?: typeof generateVoiceovers;
}

export interface VoiceStageInput {
    scenes: Scene[];
    audioDir: string;
    config: VoiceConfig;
    /** Hard ceiling for the whole stage. Defaults to 10 minutes. */
    timeoutMs?: number;
    deps?: VoiceStageDeps;
}

export interface VoiceStageResult {
    status: VoiceStatus;
    audioFiles: Map<number, AudioResult>;
    /** Narrated scenes the stage tried to voice. */
    expected: number;
    /** Scenes that produced a real audio file. */
    produced: number;
    engine: string;
    error?: string;
    detail?: string;
}

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

function narrated(scenes: Scene[]): Scene[] {
    return scenes.filter((scene) => (scene.voiceoverText || '').trim().length > 0);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
        timer.unref?.();
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

function countProduced(audioFiles: Map<number, AudioResult>, scenes: Scene[]): number {
    let produced = 0;
    for (const scene of scenes) {
        const result = audioFiles.get(scene.sceneNumber);
        if (result?.path) produced += 1;
    }
    return produced;
}

export async function runVoiceStage(input: VoiceStageInput): Promise<VoiceStageResult> {
    const voiceScenes = narrated(input.scenes);
    const engineStatus = (input.deps?.engineStatus ?? getVoiceEngineStatus)();
    const generate = input.deps?.generate ?? generateVoiceovers;

    if (voiceScenes.length === 0) {
        return {
            status: 'skipped',
            audioFiles: new Map(),
            expected: 0,
            produced: 0,
            engine: engineStatus.activeEngine,
            detail: 'No narrated scenes — nothing to synthesize.',
        };
    }

    if (!engineStatus.generationReady) {
        return {
            status: 'unavailable',
            audioFiles: new Map(),
            expected: voiceScenes.length,
            produced: 0,
            engine: engineStatus.activeEngine,
            detail: engineStatus.detail,
            error: `Voice engine unavailable: ${engineStatus.detail}`,
        };
    }

    try {
        const audioFiles = await withTimeout(
            generate(input.scenes, input.audioDir, { ...input.config, allowUnavailable: true }),
            input.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            'voice generation',
        );
        const produced = countProduced(audioFiles, voiceScenes);

        let status: VoiceStatus;
        if (produced === 0) status = 'failed';
        else if (produced < voiceScenes.length) status = 'partial';
        else status = 'completed';

        return {
            status,
            audioFiles,
            expected: voiceScenes.length,
            produced,
            engine: engineStatus.activeEngine,
            detail: `${produced}/${voiceScenes.length} scene(s) voiced with ${engineStatus.activeEngine}.`,
            error:
                status === 'failed'
                    ? `Voice generation produced no audio for any of ${voiceScenes.length} scene(s).`
                    : undefined,
        };
    } catch (error) {
        return {
            status: 'failed',
            audioFiles: new Map(),
            expected: voiceScenes.length,
            produced: 0,
            engine: engineStatus.activeEngine,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
