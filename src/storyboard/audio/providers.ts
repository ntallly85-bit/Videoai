import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    getVoices,
    isElevenLabsConfigured,
    synthesize as synthesizeElevenLabs,
} from '../../agentic/services/tts/elevenlabs';
import { logWarn } from '../../shared/logging/runtime-logging';
import { detectLocalTts, synthesizeLocal, type LocalEngine } from './local';

export type NarrationProvider = 'auto' | 'local' | 'elevenlabs';
export type NarrationEngine = LocalEngine | 'elevenlabs';

export interface NarrationRequest {
    text: string;
    outDir: string;
    provider?: NarrationProvider;
    voiceId?: string;
    rate?: number;
    signal?: AbortSignal;
    /** When ElevenLabs is explicitly selected but unusable, fall back locally. */
    allowFallback?: boolean;
}

export interface NarrationResult {
    path: string;
    engine: NarrationEngine;
    providerRequested: NarrationProvider;
    fellBack: boolean;
    fallbackReason?: string;
    cached: boolean;
}

export interface NarrationCapabilities {
    local: { available: boolean; engine: LocalEngine | null; piper: boolean; espeak: boolean; reason?: string };
    elevenlabs: { configured: boolean };
    recommended: 'local' | 'elevenlabs' | 'none';
}

export function narrationCapabilities(): NarrationCapabilities {
    const local = detectLocalTts();
    const configured = isElevenLabsConfigured();
    return {
        local: {
            available: Boolean(local.preferred),
            engine: local.preferred,
            piper: local.piper.available,
            espeak: local.espeak.available,
            reason: local.preferred ? undefined : local.piper.reason ?? local.espeak.reason,
        },
        elevenlabs: { configured },
        recommended: local.preferred ? 'local' : configured ? 'elevenlabs' : 'none',
    };
}

function cacheFileName(text: string, provider: string, voice: string, rate: number, extension: string): string {
    const hash = createHash('sha1')
        .update(`${provider}|${voice}|${rate}|${text}`)
        .digest('hex')
        .slice(0, 20);
    return `tts-${hash}${extension}`;
}

function usable(file: string): boolean {
    try {
        return fs.existsSync(file) && fs.statSync(file).size > 2000;
    } catch {
        return false;
    }
}

/**
 * Synthesize one narration clip. Local engines are tried first for `auto`
 * (offline-first); ElevenLabs is only contacted when the user asks for it.
 */
export async function synthesizeNarration(request: NarrationRequest): Promise<NarrationResult> {
    const text = request.text.trim();
    if (!text) throw new Error('نص التعليق الصوتي فارغ.');
    const provider: NarrationProvider = request.provider ?? 'auto';
    const rate = request.rate ?? 1;
    const allowFallback = request.allowFallback !== false;
    fs.mkdirSync(request.outDir, { recursive: true });

    if (provider === 'elevenlabs') {
        const voiceId = request.voiceId || 'default';
        const cachedPath = path.join(request.outDir, cacheFileName(text, 'elevenlabs', voiceId, rate, '.mp3'));
        if (usable(cachedPath)) {
            return { path: cachedPath, engine: 'elevenlabs', providerRequested: provider, fellBack: false, cached: true };
        }
        if (isElevenLabsConfigured()) {
            try {
                const result = await synthesizeElevenLabs(text, {
                    voice_id: request.voiceId,
                    outputPath: cachedPath,
                    signal: request.signal,
                });
                if (usable(result)) {
                    return { path: result, engine: 'elevenlabs', providerRequested: provider, fellBack: false, cached: false };
                }
            } catch (error) {
                const reason = `تعذّر ElevenLabs: ${(error as Error).message}`;
                logWarn('[STORYBOARD][TTS]', reason);
                if (!allowFallback) throw new Error(reason);
                const local = await synthesizeNarration({ ...request, provider: 'local' });
                return { ...local, providerRequested: provider, fellBack: true, fallbackReason: reason };
            }
        } else {
            const reason = 'مفتاح ElevenLabs غير مضبوط.';
            if (!allowFallback) throw new Error(reason);
            const local = await synthesizeNarration({ ...request, provider: 'local' });
            return { ...local, providerRequested: provider, fellBack: true, fallbackReason: reason };
        }
    }

    const local = detectLocalTts();
    if (!local.preferred) {
        throw new Error(
            `لا يوجد محرّك صوت محلي جاهز (${local.piper.reason ?? ''} / ${local.espeak.reason ?? ''}). ` +
                'ثبّت Piper أو eSpeak NG، أو اختر ElevenLabs مع مفتاح صالح.',
        );
    }
    const engine = local.preferred;
    const cachedPath = path.join(request.outDir, cacheFileName(text, engine, 'default', rate, '.wav'));
    if (usable(cachedPath)) {
        return { path: cachedPath, engine, providerRequested: provider, fellBack: false, cached: true };
    }
    const result = await synthesizeLocal({ text, outPath: cachedPath, rate, engine });
    return { path: result.path, engine: result.engine, providerRequested: provider, fellBack: false, cached: false };
}

export async function listElevenLabsVoices(): Promise<Array<{ id: string; name: string }>> {
    if (!isElevenLabsConfigured()) return [];
    const voices = await getVoices();
    return voices.map((voice) => ({ id: voice.voice_id, name: voice.name }));
}
