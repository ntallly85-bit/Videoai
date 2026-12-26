import * as fs from 'fs';
import * as path from 'path';
import { logInfo, logWarn } from '../../../shared/logging/runtime-logging.js';
import { secureCredentialRepository } from '../../../infrastructure/persistence/secure-credential-repository.js';

export interface ElevenLabsVoice { voice_id: string; name: string; category?: 'premade' | 'cloned' | 'generated'; description?: string; labels?: Record<string, string>; preview_url?: string; }
export interface ElevenLabsModel { model_id: string; name: string; can_do_text_to_speech: boolean; languages?: Array<{ language_id?: string; name?: string }>; maximum_text_length_per_request?: number; model_rates?: { character_cost_multiplier?: number }; concurrency_group?: string; }
export interface ElevenLabsUsage { character_count: number; character_limit: number; max_credit_limit_extension?: number; tier?: string; currency?: string; }
export interface ElevenLabsOptions { voice_id?: string; model?: string; stability?: number; similarity_boost?: number; style?: number; speaker_boost?: boolean; outputPath?: string; signal?: AbortSignal; }
const API_BASE = 'https://api.elevenlabs.io/v1';
const CREDENTIAL_ID = 'tts.elevenlabs.apiKey';
const DEFAULT_MODEL = 'eleven_multilingual_v2';
const DEFAULT_VOICE = '21m00Tcm4TlvDq8ikWAM';
export function isElevenLabsConfigured(): boolean { return Boolean(getApiKey()); }
function getApiKey(): string { try { return secureCredentialRepository.get(CREDENTIAL_ID) || process.env.ELEVENLABS_API_KEY || ''; } catch { return process.env.ELEVENLABS_API_KEY || ''; } }
function getApiBase(): string { return (process.env.ELEVENLABS_API_BASE_URL?.trim() || API_BASE).replace(/\/$/, ''); }
function headers(json = false): Record<string, string> { return { 'xi-api-key': getApiKey(), ...(json ? { 'Content-Type': 'application/json' } : {}) }; }
function assertConfigured(): void { if (!getApiKey()) throw new Error('ElevenLabs API key is not configured.'); }

/** Fetch account voices through v2 pagination. */
export async function getVoices(signal?: AbortSignal): Promise<ElevenLabsVoice[]> {
    assertConfigured();
    const voices: ElevenLabsVoice[] = [];
    let token: string | undefined;
    for (let page = 0; page < 20; page++) {
        const url = new URL('/v2/voices', getApiBase());
        url.searchParams.set('page_size', '100');
        if (token) url.searchParams.set('next_page_token', token);
        const res = await fetch(url, { headers: headers(), signal });
        if (!res.ok) throw new Error(`ElevenLabs voices request failed (${res.status}).`);
        const data: any = await res.json();
        for (const v of data.voices || []) voices.push({ voice_id: v.voice_id, name: v.name, category: v.category, description: v.description, labels: v.labels, preview_url: v.preview_url });
        if (!data.has_more || !data.next_page_token) break;
        token = data.next_page_token;
    }
    return voices;
}
export async function getModels(signal?: AbortSignal): Promise<ElevenLabsModel[]> {
    assertConfigured();
    const res = await fetch(`${getApiBase()}/models`, { headers: headers(), signal });
    if (!res.ok) throw new Error(`ElevenLabs models request failed (${res.status}).`);
    const data: any[] = await res.json();
    return data.filter(m => m.can_do_text_to_speech).map(m => ({ model_id: m.model_id, name: m.name, can_do_text_to_speech: true, languages: m.languages, maximum_text_length_per_request: m.maximum_text_length_per_request, model_rates: m.model_rates, concurrency_group: m.concurrency_group }));
}
export async function getUsage(signal?: AbortSignal): Promise<ElevenLabsUsage> {
    assertConfigured();
    const res = await fetch(`${getApiBase()}/user/subscription`, { headers: headers(), signal });
    if (!res.ok) throw new Error(`ElevenLabs subscription request failed (${res.status}).`);
    const d: any = await res.json();
    return { character_count: d.character_count, character_limit: d.character_limit, max_credit_limit_extension: d.max_credit_limit_extension, tier: d.tier, currency: d.currency };
}
export function estimateUsage(text: string, multiplier = 1): { characters: number; credits: number } { const characters = Array.from(text).length; return { characters, credits: Math.ceil(characters * multiplier) }; }
export async function checkConnection(): Promise<{ ok: boolean; status: number; error?: string }> {
    if (!getApiKey()) return { ok: false, status: 400, error: 'ElevenLabs API key is not configured.' };
    try { const res = await fetch(`${getApiBase()}/user`, { headers: headers() }); return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status, error: `ElevenLabs rejected the key (${res.status}).` }; }
    catch (error: any) { return { ok: false, status: 502, error: `ElevenLabs connection failed: ${error?.message || 'network error'}` }; }
}
/** Download the provider-supplied preview; it does not synthesize new audio. */
export async function previewVoice(voiceId: string = DEFAULT_VOICE, signal?: AbortSignal): Promise<string> {
    const voice = (await getVoices(signal)).find(v => v.voice_id === voiceId);
    if (!voice?.preview_url) throw new Error('No preview audio is available for this voice.');
    const res = await fetch(voice.preview_url, { signal });
    if (!res.ok) throw new Error(`Voice preview download failed (${res.status}).`);
    const outDir = path.resolve(process.cwd(), 'workspace', 'tts-preview'); fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, `elevenlabs-${voiceId}.mp3`); fs.writeFileSync(outPath, Buffer.from(await res.arrayBuffer())); return outPath;
}
/** Per-request character budget (ElevenLabs accepts ~5000). Override with ELEVENLABS_MAX_TEXT_CHARS. */
export function maxCharsPerRequest(): number {
    const raw = Number(process.env.ELEVENLABS_MAX_TEXT_CHARS ?? 4500);
    return Number.isFinite(raw) && raw >= 100 ? Math.floor(raw) : 4500;
}

/**
 * Split long narration into ordered chunks that each fit the per-request limit.
 * Sentence boundaries are preferred (English `. ! ?` and Arabic `؟`/CJK marks +
 * newlines); a single over-long sentence is further split by whitespace, then by
 * character. Order and punctuation are preserved so the spoken text never
 * re-orders sentences.
 */
export function splitTextForTts(rawText: string, maxChars: number = maxCharsPerRequest()): string[] {
    const limit = Math.max(50, Math.floor(maxChars));
    const text = String(rawText ?? '').replace(/\r\n?/g, '\n').trim();
    if (!text) return [];
    if (Array.from(text).length <= limit) return [text];

    const chunks: string[] = [];
    let current = '';
    const flush = () => {
        const trimmed = current.trim();
        if (trimmed) chunks.push(trimmed);
        current = '';
    };
    const fits = (value: string) => Array.from(value.trim()).length <= limit;

    // Sentence-ish units: run of non-terminators followed by any terminators/newlines.
    const units = text.match(/[^.!?؟。！？\n]+[.!?؟。！？\n]*|\n+/g) ?? [text];

    for (const unit of units) {
        if (fits(unit)) {
            if (!fits(current + unit)) flush();
            current += unit;
            continue;
        }
        // Oversized unit: split by whitespace first, then by character as a last resort.
        for (const token of unit.split(/(\s+)/)) {
            if (!token) continue;
            if (!fits(token)) {
                for (const ch of Array.from(token)) {
                    if (!fits(current + ch)) flush();
                    current += ch;
                }
                continue;
            }
            if (!fits(current + token)) flush();
            current += token;
        }
    }
    flush();
    return chunks.length ? chunks : [text];
}

/** Production synthesis call. Diagnostics/tests must mock this; it may consume account credits. */
export async function synthesize(text: string, options: ElevenLabsOptions = {}): Promise<string> {
    assertConfigured();
    const voiceId = options.voice_id || DEFAULT_VOICE, model = options.model || DEFAULT_MODEL;
    const dest = options.outputPath || path.resolve(process.cwd(), 'workspace', 'tts-output', `elevenlabs-${Date.now()}.mp3`);
    const chunks = splitTextForTts(text);
    if (chunks.length === 0) throw new Error('ElevenLabs TTS requires non-empty text.');
    logInfo(`[ELEVENLABS] Synthesizing voice=${voiceId} model=${model} chars=${Array.from(text).length} chunks=${chunks.length}`);
    try {
        const parts: Buffer[] = [];
        for (const chunk of chunks) {
            if (options.signal?.aborted) throw options.signal.reason ?? new Error('ElevenLabs synthesis aborted.');
            const res = await fetch(`${getApiBase()}/text-to-speech/${encodeURIComponent(voiceId)}`, { method: 'POST', headers: headers(true), signal: options.signal, body: JSON.stringify({ text: chunk, model_id: model, voice_settings: { stability: options.stability ?? 0.5, similarity_boost: options.similarity_boost ?? 0.75, style: options.style ?? 0.5, use_speaker_boost: options.speaker_boost ?? true } }) });
            if (!res.ok) throw new Error(`ElevenLabs TTS failed (${res.status}).`);
            parts.push(Buffer.from(await res.arrayBuffer()));
        }
        const buffer = Buffer.concat(parts);
        fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, buffer);
        logInfo(`[ELEVENLABS] Generated chars=${Array.from(text).length} chunks=${chunks.length} bytes=${buffer.byteLength}`); return dest;
    } catch (e: any) { logWarn(`[ELEVENLABS] synthesize failed: ${e?.name === 'AbortError' ? 'aborted' : e?.message ?? 'request failed'}`); throw e; }
}
export async function getRecommendedVoices(): Promise<ElevenLabsVoice[]> { return (await getVoices()).filter(v => v.category === 'premade').sort((a, b) => a.name.localeCompare(b.name)); }
