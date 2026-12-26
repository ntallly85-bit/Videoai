import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
    aiProviderRepository,
    type AiProviderKind,
    type AiProviderRecord,
    type AiProviderRepository,
    type PublicCredential,
    type PublicProvider,
} from '../infrastructure/persistence/ai-provider-repository.js';
import {
    getPreset,
    listPresets,
    protocolFor,
    type ProviderCapability,
    type ProviderPreset,
    type ProviderProtocol,
} from '../lib/ai/provider-catalog.js';
import { generateSceneImage } from '../lib/gen-image.js';
import { imageProvidersService, FREELLM_KINDS } from './image-providers.service.js';
import { llmRoutingRepository } from '../infrastructure/persistence/llm-routing-repository.js';
import { redactSecrets } from './llm/provider-adapters.js';

export type ProviderChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type ProviderUsage = { promptTokens?: number; completionTokens?: number; totalTokens?: number };

type ChatResult = { content: string; model: string; usage?: ProviderUsage };

const MAX_KEY_ATTEMPTS = 3;

function normalizeBaseUrl(value: string): string {
    return value.trim().replace(/\/+$/, '');
}

/** Ordered Ollama endpoints: explicit (or env) first, then Termux-friendly defaults. */
function ollamaCandidateUrls(explicit?: string): string[] {
    const urls: string[] = [];
    const push = (value?: string) => {
        if (!value) return;
        let v = value.trim();
        if (!v) return;
        if (!/^https?:\/\//i.test(v)) v = `http://${v}`;
        v = v.replace(/\/+$/, '').replace('://0.0.0.0', '://127.0.0.1');
        if (!urls.includes(v)) urls.push(v);
    };
    push(explicit);
    if (!explicit) {
        push(process.env.OLLAMA_HOST);
        push(process.env.OLLAMA_URL);
        push(process.env.OLLAMA_BASE_URL);
        push('http://127.0.0.1:11434');
        push('http://localhost:11434');
    }
    return urls;
}

function providerTimeoutMs(): number {
    const raw = Number(process.env.AI_PROVIDER_TIMEOUT_MS ?? 60000);
    if (!Number.isFinite(raw)) return 60000;
    return Math.min(300000, Math.max(100, Math.round(raw)));
}

async function fetchWithTimeout(url: string, init: RequestInit, label: string): Promise<Response> {
    const timeoutMs = providerTimeoutMs();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
        if (controller.signal.aborted) {
            throw new Error(`${label} request timed out after ${timeoutMs}ms.`);
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

function authHeaders(provider: AiProviderRecord, protocol: ProviderProtocol, key?: string): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const style = getPreset(provider.kind)?.authStyle ?? 'bearer';
    if (!key) return headers;
    if (protocol === 'anthropic' || style === 'x-api-key') {
        headers['x-api-key'] = key;
        headers['anthropic-version'] = process.env.ANTHROPIC_VERSION || '2023-06-01';
    } else if (style === 'azure-api-key') {
        headers['api-key'] = key;
    } else {
        headers.Authorization = `Bearer ${key}`;
    }
    return headers;
}

function usageFrom(json: any): ProviderUsage | undefined {
    if (!json?.usage) return undefined;
    const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : undefined);
    return {
        promptTokens: num(json.usage.prompt_tokens ?? json.usage.input_tokens),
        completionTokens: num(json.usage.completion_tokens ?? json.usage.output_tokens),
        totalTokens: num(json.usage.total_tokens),
    };
}

function openaiChatUrl(base: string): string {
    const normalized = normalizeBaseUrl(base);
    return normalized.endsWith('/chat/completions') ? normalized : `${normalized}/chat/completions`;
}

function openaiModelsUrl(base: string): string {
    const normalized = normalizeBaseUrl(base);
    return normalized.endsWith('/models') ? normalized : `${normalized}/models`;
}

function headerSecret(headers: Record<string, string>): string | undefined {
    const auth = headers.Authorization || headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    return headers['x-api-key'] || headers['api-key'];
}

/** Turn an HTTP status into an actionable message (no keys, no URLs). */
function describeHttpError(label: string, status: number, body?: string): string {
    const detail = body ? `: ${body.slice(0, 200)}` : '';
    if (status === 401) return `${label}: مفتاح API غير صالح أو مفقود (HTTP 401). تحقّق من المفتاح${detail}`;
    if (status === 403) return `${label}: الوصول ممنوع (HTTP 403). المفتاح لا يملك صلاحية لهذا المسار${detail}`;
    if (status === 404) return `${label}: المسار غير موجود (HTTP 404). تحقّق من Base URL (غالبًا يجب أن ينتهي بـ /v1)${detail}`;
    if (status === 429) return `${label}: تجاوز حد الاستخدام (HTTP 429). انتظر قليلًا ثم أعد المحاولة${detail}`;
    if (status >= 500) return `${label}: خطأ في الخادم (HTTP ${status}). قد يكون المزوّد متوقفًا مؤقتًا${detail}`;
    return `${label} returned HTTP ${status}${detail}`;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, label: string): Promise<any> {
    const response = await fetchWithTimeout(url, { method: 'POST', headers, body: JSON.stringify(body) }, label);
    if (!response.ok) {
        const text = redactSecrets(await response.text().catch(() => ''), [headerSecret(headers)]);
        throw new Error(describeHttpError(label, response.status, text));
    }
    return response.json();
}

// ── Protocol adapters ────────────────────────────────────────────────────────

async function chatOpenAi(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const json = await postJson(
        openaiChatUrl(provider.baseUrl),
        authHeaders(provider, 'openai', key),
        { model: provider.model, messages, temperature: 0.7, max_tokens: 2048 },
        provider.name,
    );
    return { content: String(json?.choices?.[0]?.message?.content || ''), model: provider.model, usage: usageFrom(json) };
}

async function chatAzure(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const version = process.env.AZURE_OPENAI_API_VERSION || '2024-08-01-preview';
    const base = normalizeBaseUrl(provider.baseUrl);
    const url = base.endsWith('/chat/completions') ? `${base}?api-version=${version}` : `${base}/chat/completions?api-version=${version}`;
    const json = await postJson(url, authHeaders(provider, 'azure-openai', key), { model: provider.model, messages, temperature: 0.7, max_tokens: 2048 }, provider.name);
    return { content: String(json?.choices?.[0]?.message?.content || ''), model: provider.model, usage: usageFrom(json) };
}

async function chatAnthropic(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const system = messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n');
    const body: Record<string, unknown> = {
        model: provider.model,
        max_tokens: 2048,
        messages: messages
            .filter((message) => message.role !== 'system')
            .map((message) => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: message.content })),
    };
    if (system) body.system = system;
    const json = await postJson(`${normalizeBaseUrl(provider.baseUrl)}/messages`, authHeaders(provider, 'anthropic', key), body, provider.name);
    const content = Array.isArray(json?.content)
        ? json.content.filter((part: any) => part?.type === 'text').map((part: any) => String(part.text || '')).join('')
        : '';
    return { content, model: provider.model, usage: usageFrom(json) };
}

async function chatGemini(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const system = messages.find((message) => message.role === 'system');
    const base = normalizeBaseUrl(provider.baseUrl);
    const url = `${base}/v1beta/models/${encodeURIComponent(provider.model)}:generateContent${key ? `?key=${encodeURIComponent(key)}` : ''}`;
    const json = await postJson(
        url,
        { 'Content-Type': 'application/json' },
        {
            system_instruction: system ? { parts: [{ text: system.content }] } : undefined,
            contents: messages
                .filter((message) => message.role !== 'system')
                .map((message) => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] })),
        },
        provider.name,
    );
    const content = Array.isArray(json?.candidates?.[0]?.content?.parts)
        ? json.candidates[0].content.parts.map((part: any) => String(part?.text || '')).join('')
        : '';
    return { content, model: provider.model, usage: usageFrom(json) };
}

async function chatOllama(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const json = await postJson(
        `${normalizeBaseUrl(provider.baseUrl)}/api/chat`,
        authHeaders(provider, 'ollama', key),
        { model: provider.model, messages, stream: false },
        provider.name,
    );
    return { content: String(json?.message?.content || ''), model: provider.model, usage: usageFrom(json) };
}

async function chatCohere(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const json = await postJson(
        `${normalizeBaseUrl(provider.baseUrl)}/v2/chat`,
        authHeaders(provider, 'cohere', key),
        { model: provider.model, messages },
        provider.name,
    );
    const content = Array.isArray(json?.message?.content)
        ? json.message.content.map((part: any) => String(part?.text || '')).join('')
        : '';
    return { content, model: provider.model, usage: usageFrom(json) };
}

async function chatCloudflare(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const url = `${normalizeBaseUrl(provider.baseUrl)}/${provider.model}`;
    const json = await postJson(url, authHeaders(provider, 'cloudflare', key), { messages, stream: false }, provider.name);
    return { content: String(json?.result?.response || ''), model: provider.model, usage: usageFrom(json) };
}

async function request(provider: AiProviderRecord, messages: ProviderChatMessage[], key?: string): Promise<ChatResult> {
    const protocol = protocolFor(provider.kind);
    switch (protocol) {
        case 'openai':
            return chatOpenAi(provider, messages, key);
        case 'azure-openai':
            return chatAzure(provider, messages, key);
        case 'anthropic':
            return chatAnthropic(provider, messages, key);
        case 'gemini':
            return chatGemini(provider, messages, key);
        case 'ollama':
            return chatOllama(provider, messages, key);
        case 'cohere':
            return chatCohere(provider, messages, key);
        case 'cloudflare':
            return chatCloudflare(provider, messages, key);
        case 'custom':
        default:
            throw new Error(
                `${provider.name}: the "${provider.kind}" protocol is not a chat protocol. ` +
                    'Pick a text preset, or use an OpenAI-compatible endpoint for chat.',
            );
    }
}

export class AiProviderService {
    constructor(private readonly repo: AiProviderRepository = aiProviderRepository) {}

    list(): PublicProvider[] { return this.repo.all(); }
    get(id: string): AiProviderRecord { return this.repo.get(id); }
    create(input: Parameters<AiProviderRepository['create']>[0]) {
        return this.repo.create(input);
    }
    update(id: string, patch: Parameters<AiProviderRepository['update']>[1]) { return this.repo.update(id, patch); }
    remove(id: string) { return this.repo.remove(id); }

    presets(): ProviderPreset[] { return listPresets(); }

    reorder(ids: string[]) { return this.repo.reorder(ids); }
    exclude(id: string, minutes: number) { return this.repo.excludeFor(id, Math.max(1, minutes) * 60_000); }
    include(id: string) { return this.repo.clearExclusion(id); }

    routing() { return llmRoutingRepository.snapshot(60); }
    updateRouting(patch: Parameters<typeof llmRoutingRepository.updateSettings>[0]) {
        return llmRoutingRepository.updateSettings(patch);
    }
    resetRotation() {
        llmRoutingRepository.resetCursor();
        return llmRoutingRepository.snapshot(1);
    }
    clearUsage() { llmRoutingRepository.clearUsage(); }

    /**
     * Static preset capabilities plus the dynamic image verdict for routers:
     * FreeLLMAPI is only image-capable once discovery found an images route or
     * an image model, so it must not be advertised as an image provider before.
     */
    capabilities(id: string): ProviderCapability[] {
        const record = this.repo.get(id);
        const base = getPreset(record.kind)?.capabilities ?? ['text'];
        if (base.includes('image-generation')) return base;
        try {
            const row = imageProvidersService.list().find((item) => item.id === id);
            if (row?.supportsImageGeneration) return [...base, 'image-generation'];
        } catch {
            // Listing is read-only; on failure keep the static capabilities.
        }
        return base;
    }

    listCredentials(id: string): PublicCredential[] { return this.repo.listCredentials(id); }
    addCredential(id: string, apiKey: string, label?: string): PublicCredential { return this.repo.addCredential(id, apiKey, label); }
    removeCredential(id: string, credentialId: string): void { return this.repo.removeCredential(id, credentialId); }

    async chat(messages: ProviderChatMessage[], providerId?: string): Promise<{ content: string; model: string; providerId: string; usage?: ProviderUsage }> {
        const provider = providerId ? this.repo.get(providerId) : this.selectProvider();
        if (!provider || !provider.enabled) throw new Error('No enabled default AI provider is configured.');
        const result = await this.requestWithRotation(provider, messages);
        this.repo.update(provider.id, { status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
        return { ...result, providerId: provider.id };
    }

    /** Try up to MAX_KEY_ATTEMPTS credentials, marking each failure for cooldown. */
    private async requestWithRotation(provider: AiProviderRecord, messages: ProviderChatMessage[]): Promise<ChatResult> {
        const entries = this.repo.secretEntries(provider.id).slice(0, MAX_KEY_ATTEMPTS);
        const attempts: Array<{ credentialId?: string; value?: string }> = entries.length ? entries : [{ credentialId: undefined, value: undefined }];
        let lastError: unknown;
        for (const attempt of attempts) {
            try {
                const result = await request(provider, messages, attempt.value);
                if (!result.content) throw new Error(`${provider.name} returned an empty response.`);
                if (attempt.credentialId) this.repo.markCredentialResult(provider.id, attempt.credentialId, true);
                return result;
            } catch (error) {
                const message = redactSecrets(error instanceof Error ? error.message : String(error), [attempt.value]);
                lastError = new Error(message);
                if (attempt.credentialId) {
                    this.repo.markCredentialResult(provider.id, attempt.credentialId, false, message);
                }
            }
        }
        throw lastError instanceof Error ? lastError : new Error(String(lastError ?? `${provider.name} request failed.`));
    }

    /** Select an explicit/default provider, otherwise prefer local Ollama. Never silently select a cloud provider. */
    selectProvider(providerId?: string): AiProviderRecord {
        if (providerId) return this.repo.get(providerId);
        const configuredDefault = this.repo.getDefault();
        if (configuredDefault) return configuredDefault;
        const local = this.repo.all().find((provider) => provider.enabled && provider.kind === 'ollama');
        if (local) return this.repo.get(local.id);
        throw new Error('No enabled AI provider is configured. Add Ollama or explicitly mark a provider as default.');
    }

    async listModels(id: string): Promise<string[]> {
        const provider = this.repo.get(id);
        const protocol = protocolFor(provider.kind);
        const key = this.repo.secret(id);
        if (protocol === 'ollama') {
            const response = await fetchWithTimeout(`${normalizeBaseUrl(provider.baseUrl)}/api/tags`, {}, provider.name);
            if (!response.ok) throw new Error(describeHttpError('Ollama', response.status));
            const json = await response.json();
            const models = Array.isArray(json?.models) ? json.models.map((m: any) => String(m.name || '')).filter(Boolean) : [];
            this.repo.update(id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
            return models;
        }
        if (protocol === 'gemini') {
            const url = `${normalizeBaseUrl(provider.baseUrl)}/v1beta/models${key ? `?key=${encodeURIComponent(key)}` : ''}`;
            const response = await fetchWithTimeout(url, {}, provider.name);
            if (!response.ok) throw new Error(describeHttpError(provider.name, response.status));
            const json = await response.json();
            const models = Array.isArray(json?.models)
                ? json.models.map((m: any) => String(m.name || '').replace(/^models\//, '')).filter(Boolean)
                : [];
            this.repo.update(id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
            return models;
        }
        const response = await fetchWithTimeout(openaiModelsUrl(provider.baseUrl), { headers: authHeaders(provider, protocol, key) }, provider.name);
        if (!response.ok) throw new Error(describeHttpError(provider.name, response.status));
        const json = await response.json();
        const models = Array.isArray(json?.data) ? json.data.map((m: any) => String(m.id || '')).filter(Boolean) : [];
        this.repo.update(id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
        return models;
    }

    async discoverOllama(baseUrl?: string): Promise<{
        reachable: true;
        baseUrl: string;
        models: string[];
        modelInfo: { name: string; size?: number; modifiedAt?: string; family?: string; parameterSize?: string; quantization?: string }[];
        attempts: { url: string; error: string }[];
        provider: PublicProvider | null;
    }> {
        const explicit = typeof baseUrl === 'string' && baseUrl.trim() ? baseUrl.trim() : undefined;
        const candidates = ollamaCandidateUrls(explicit);
        const attempts: { url: string; error: string }[] = [];

        let chosen: { url: string; models: string[]; modelInfo: { name: string; size?: number; modifiedAt?: string; family?: string; parameterSize?: string; quantization?: string }[] } | null = null;
        for (const url of candidates) {
            try {
                const response = await fetchWithTimeout(`${url}/api/tags`, {}, 'Ollama');
                if (!response.ok) throw new Error(describeHttpError('Ollama', response.status));
                const json: any = await response.json().catch(() => ({}));
                const modelInfo = Array.isArray(json?.models)
                    ? json.models.map((m: any) => ({
                        name: String(m?.name || m?.model || ''),
                        size: typeof m?.size === 'number' ? m.size : undefined,
                        modifiedAt: typeof m?.modified_at === 'string' ? m.modified_at : undefined,
                        family: m?.details?.family ? String(m.details.family) : undefined,
                        parameterSize: m?.details?.parameter_size ? String(m.details.parameter_size) : undefined,
                        quantization: m?.details?.quantization_level ? String(m.details.quantization_level) : undefined,
                    })).filter((m: any) => m.name)
                    : [];
                const models = modelInfo.map((m: any) => m.name);
                if (models.length === 0) {
                    // Some builds only expose the OpenAI-compatible list.
                    try {
                        const v1 = await fetchWithTimeout(`${url}/v1/models`, {}, 'Ollama');
                        if (v1.ok) {
                            const j: any = await v1.json().catch(() => ({}));
                            const more = Array.isArray(j?.data) ? j.data.map((m: any) => String(m?.id || '')).filter(Boolean) : [];
                            for (const name of more) {
                                if (!models.includes(name)) { models.push(name); modelInfo.push({ name }); }
                            }
                        }
                    } catch {
                        // /v1 is optional; ignore.
                    }
                }
                chosen = { url, models, modelInfo };
                break;
            } catch (error) {
                attempts.push({ url, error: redactSecrets(error instanceof Error ? error.message : String(error)) });
            }
        }

        if (!chosen) {
            const hint = 'تأكد من تشغيل Ollama وسماعه على المنفذ 11434. على Android/Termux شغّله على 0.0.0.0 واستخدم عنوان الجهاز، أو أدخل العنوان الصحيح في الحقل.';
            const detail = attempts.length ? ` (${attempts.map((a) => `${a.url} → ${a.error}`).join(' | ')})` : '';
            const message = `تعذّر الوصول إلى Ollama من العناوين: ${candidates.join(', ')}. ${hint}${detail}`;
            const saved = this.list().find((provider) => provider.kind === 'ollama' && candidates.includes(normalizeBaseUrl(provider.baseUrl)));
            if (saved) {
                this.update(saved.id, { status: 'failed', lastError: message.slice(0, 500), lastTestAt: new Date().toISOString() });
            }
            throw new Error(message);
        }

        const normalized = chosen.url;
        const existing = this.list().find((provider) => provider.kind === 'ollama' && normalizeBaseUrl(provider.baseUrl) === normalized);
        const models = chosen.models;
        const reachableResult = {
            reachable: true as const,
            baseUrl: normalized,
            modelInfo: chosen.modelInfo,
            attempts,
        };
        if (models.length === 0) {
            const provider = existing
                ? this.update(existing.id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined })
                : null;
            return { ...reachableResult, models, provider };
        }
        const requested = process.env.OLLAMA_SCRIPT_MODEL || process.env.OLLAMA_MODEL || '';
        const selectedModel = models.includes(requested) ? requested : models.includes('qwen2.5:0.5b') ? 'qwen2.5:0.5b' : models[0];
        const provider = existing
            ? this.update(existing.id, { model: selectedModel, models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined })
            : this.create({ name: this.uniqueOllamaName(), kind: 'ollama', baseUrl: normalized, model: selectedModel, enabled: true, isDefault: false });
        const created = !existing ? this.list().find((item) => item.id === provider.id) : undefined;
        const finalProvider = created
            ? this.update(created.id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined })
            : provider;
        return { ...reachableResult, models, provider: finalProvider };
    }

    private uniqueOllamaName(): string {
        const names = new Set(this.list().map((provider) => provider.name));
        if (!names.has('Ollama (Local)')) return 'Ollama (Local)';
        let index = 2;
        while (names.has(`Ollama (Local ${index})`)) index += 1;
        return `Ollama (Local ${index})`;
    }

    async test(id: string): Promise<{
        ok: boolean;
        model: string;
        latencyMs: number;
        mode: 'text' | 'image' | 'models';
        reply?: string;
        bytes?: number;
        models?: number;
        error?: string;
    }> {
        const provider = this.repo.get(id);
        const started = Date.now();
        const capabilities = this.capabilities(id);
        try {
            if (capabilities.includes('text') || capabilities.includes('vision')) {
                const result = await this.requestWithRotation(provider, [{ role: 'user', content: 'Reply with exactly: OK' }]);
                this.repo.update(id, { status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
                return {
                    ok: true,
                    model: result.model,
                    latencyMs: Date.now() - started,
                    mode: 'text',
                    reply: result.content.slice(0, 240),
                };
            }
            if (capabilities.includes('image-generation')) {
                const result = await this.testImage(id);
                return {
                    ok: result.ok,
                    model: provider.model,
                    latencyMs: Date.now() - started,
                    mode: 'image',
                    bytes: result.bytes,
                    error: result.error,
                };
            }
            const models = await this.listModels(id);
            return {
                ok: true,
                model: provider.model,
                latencyMs: Date.now() - started,
                mode: 'models',
                models: models.length,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.repo.update(id, { status: 'failed', lastTestAt: new Date().toISOString(), lastError: message.slice(0, 500) });
            return { ok: false, model: provider.model, latencyMs: Date.now() - started, mode: 'text', error: message };
        }
    }

    /**
     * Render one throwaway image through the provider's image path so adapter
     * mistakes surface here instead of mid-render. Costs one provider call.
     */
    async testImage(id: string): Promise<{ ok: boolean; bytes?: number; error?: string }> {
        this.repo.get(id); // unknown ids fail here, before spending a provider call
        const outDir = path.join(os.tmpdir(), `videoai-image-probe-${process.pid}-${randomBytes(4).toString('hex')}`);
        try {
            const out = await generateSceneImage({
                prompt: 'a red apple on a wooden table, soft natural light',
                outDir,
                filename: 'probe.png',
                orientation: 'square',
                providerId: id,
                strict: true,
            });
            if (!out || !fs.existsSync(out)) throw new Error('Provider returned no image.');
            const bytes = fs.statSync(out).size;
            const at = new Date().toISOString();
            this.repo.update(id, { status: 'healthy', lastTestAt: at, lastError: undefined });
            if (FREELLM_KINDS.has(this.repo.get(id).kind)) imageProvidersService.markImageVerified(id, at);
            return { ok: true, bytes };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.repo.update(id, { status: 'failed', lastTestAt: new Date().toISOString(), lastError: message.slice(0, 500) });
            return { ok: false, error: message };
        } finally {
            fs.rmSync(outDir, { recursive: true, force: true });
        }
    }
}

export const aiProviderService = new AiProviderService();
