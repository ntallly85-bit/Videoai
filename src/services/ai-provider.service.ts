import { aiProviderRepository, type AiProviderKind, type AiProviderRecord, type PublicProvider } from '../infrastructure/persistence/ai-provider-repository.js';

export type ProviderChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

function normalizeBaseUrl(value: string): string {
    return value.trim().replace(/\/$/, '');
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

function endpoint(provider: AiProviderRecord): string {
    const base = normalizeBaseUrl(provider.baseUrl);
    if (provider.kind === 'ollama') return `${base}/api/chat`;
    if (provider.kind === 'gemini') return `${base}/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`;
    return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

function headers(provider: AiProviderRecord, key?: string): Record<string, string> {
    const result: Record<string, string> = { 'Content-Type': 'application/json' };
    if (key) result.Authorization = `Bearer ${key}`;
    return result;
}

function parseContent(provider: AiProviderRecord, json: any): string {
    if (provider.kind === 'ollama') return String(json?.message?.content || '');
    if (provider.kind === 'gemini') return String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '');
    return String(json?.choices?.[0]?.message?.content || '');
}

async function request(provider: AiProviderRecord, messages: ProviderChatMessage[], apiKey?: string): Promise<{ content: string; model: string; usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } }> {
    const url = endpoint(provider);
    const body = provider.kind === 'ollama'
        ? { model: provider.model, messages, stream: false }
        : provider.kind === 'gemini'
          ? { system_instruction: messages.find((m) => m.role === 'system') ? { parts: [{ text: messages.find((m) => m.role === 'system')!.content }] } : undefined, contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: { responseMimeType: 'application/json' } }
          : { model: provider.model, messages, temperature: 0.7, max_tokens: 2048 };
    const requestHeaders = headers(provider, apiKey);
    const finalUrl = provider.kind === 'gemini' && apiKey ? `${url}?key=${encodeURIComponent(apiKey)}` : url;
    const response = await fetchWithTimeout(finalUrl, { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) }, provider.name);
    if (!response.ok) throw new Error(`${provider.name} returned HTTP ${response.status}: ${(await response.text()).slice(0, 240)}`);
    const json = await response.json();
    const content = parseContent(provider, json);
    if (!content) throw new Error(`${provider.name} returned an empty response.`);
    const usage = json?.usage ? {
        promptTokens: Number.isFinite(Number(json.usage.prompt_tokens)) ? Number(json.usage.prompt_tokens) : undefined,
        completionTokens: Number.isFinite(Number(json.usage.completion_tokens)) ? Number(json.usage.completion_tokens) : undefined,
        totalTokens: Number.isFinite(Number(json.usage.total_tokens)) ? Number(json.usage.total_tokens) : undefined,
    } : undefined;
    return { content, model: provider.model, usage };
}

export class AiProviderService {
    list(): PublicProvider[] { return aiProviderRepository.all(); }
    get(id: string): AiProviderRecord { return aiProviderRepository.get(id); }
    create(input: { name: string; kind: AiProviderKind; baseUrl: string; model: string; apiKey?: string; enabled?: boolean; isDefault?: boolean }) { return aiProviderRepository.create(input); }
    update(id: string, patch: Parameters<typeof aiProviderRepository.update>[1]) { return aiProviderRepository.update(id, patch); }
    remove(id: string) { return aiProviderRepository.remove(id); }

    async chat(messages: ProviderChatMessage[], providerId?: string): Promise<{ content: string; model: string; providerId: string; usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } }> {
        const provider = providerId ? aiProviderRepository.get(providerId) : this.selectProvider();
        if (!provider || !provider.enabled) throw new Error('No enabled default AI provider is configured.');
        const result = await request(provider, messages, provider.encryptedApiKey ? aiProviderRepository.secret(provider.id) : undefined);
        aiProviderRepository.update(provider.id, { status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
        return { ...result, providerId: provider.id };
    }

    /** Select an explicit/default provider, otherwise prefer local Ollama. Never silently select a cloud provider. */
    selectProvider(providerId?: string): AiProviderRecord {
        if (providerId) return aiProviderRepository.get(providerId);
        const configuredDefault = aiProviderRepository.getDefault();
        if (configuredDefault) return configuredDefault;
        const local = aiProviderRepository.all().find((provider) => provider.enabled && provider.kind === 'ollama');
        if (local) return aiProviderRepository.get(local.id);
        throw new Error('No enabled AI provider is configured. Add Ollama or explicitly mark a provider as default.');
    }

    async listModels(id: string): Promise<string[]> {
        const provider = aiProviderRepository.get(id);
        if (provider.kind === 'ollama') {
            const response = await fetchWithTimeout(`${normalizeBaseUrl(provider.baseUrl)}/api/tags`, {}, provider.name);
            if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
            const json = await response.json();
            const models = Array.isArray(json?.models) ? json.models.map((m: any) => String(m.name || '')).filter(Boolean) : [];
            aiProviderRepository.update(id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
            return models;
        }
        const response = await fetchWithTimeout(`${normalizeBaseUrl(provider.baseUrl)}/models`, { headers: headers(provider, provider.encryptedApiKey ? aiProviderRepository.secret(id) : undefined) }, provider.name);
        if (!response.ok) throw new Error(`${provider.name} returned HTTP ${response.status}`);
        const json = await response.json();
        const models = Array.isArray(json?.data) ? json.data.map((m: any) => String(m.id || '')).filter(Boolean) : [];
        aiProviderRepository.update(id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
        return models;
    }

    async discoverOllama(baseUrl = process.env.OLLAMA_URL || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434') {
        const normalized = normalizeBaseUrl(baseUrl);
        const existing = this.list().find((provider) => provider.kind === 'ollama' && provider.baseUrl.replace(/\/$/, '') === normalized);
        let json: any;
        try {
            const response = await fetchWithTimeout(`${normalized}/api/tags`, {}, 'Ollama');
            if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
            json = await response.json();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (existing) {
                this.update(existing.id, { status: 'failed', lastError: message.slice(0, 500), lastTestAt: new Date().toISOString() });
            }
            throw error;
        }
        const models = Array.isArray(json?.models) ? json.models.map((m: any) => String(m.name || '')).filter(Boolean) : [];
        if (models.length === 0) {
            return { reachable: true, baseUrl: normalized, models, provider: existing ?? null };
        }
        const selectedModel = models.includes(process.env.OLLAMA_SCRIPT_MODEL || '')
            ? process.env.OLLAMA_SCRIPT_MODEL!
            : models.includes('qwen2.5:0.5b') ? 'qwen2.5:0.5b' : models[0] || 'qwen2.5:0.5b';
        const provider = existing
            ? this.update(existing.id, { model: selectedModel, models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined })
            : this.create({ name: this.uniqueOllamaName(), kind: 'ollama', baseUrl: normalized, model: selectedModel, enabled: true, isDefault: false });
        const created = !existing ? this.list().find((item) => item.id === provider.id) : undefined;
        return { reachable: true, baseUrl: normalized, models, provider: created ? this.update(created.id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined }) : provider };
    }

    private uniqueOllamaName(): string {
        const names = new Set(this.list().map((provider) => provider.name));
        if (!names.has('Ollama (Local)')) return 'Ollama (Local)';
        let index = 2;
        while (names.has(`Ollama (Local ${index})`)) index += 1;
        return `Ollama (Local ${index})`;
    }

    async test(id: string): Promise<{ ok: boolean; model: string; error?: string }> {
        const provider = aiProviderRepository.get(id);
        try {
            const result = await request(provider, [{ role: 'user', content: 'Reply with exactly: OK' }], provider.encryptedApiKey ? aiProviderRepository.secret(id) : undefined);
            aiProviderRepository.update(id, { status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
            return { ok: true, model: result.model };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            aiProviderRepository.update(id, { status: 'failed', lastTestAt: new Date().toISOString(), lastError: message.slice(0, 500) });
            return { ok: false, model: provider.model, error: message };
        }
    }
}

export const aiProviderService = new AiProviderService();
