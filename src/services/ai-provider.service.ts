import { aiProviderRepository, type AiProviderKind, type AiProviderRecord, type PublicProvider } from '../infrastructure/persistence/ai-provider-repository.js';

export type ProviderChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

function normalizeBaseUrl(value: string): string {
    return value.trim().replace(/\/$/, '');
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

async function request(provider: AiProviderRecord, messages: ProviderChatMessage[], apiKey?: string): Promise<{ content: string; model: string }> {
    const url = endpoint(provider);
    const body = provider.kind === 'ollama'
        ? { model: provider.model, messages, stream: false }
        : provider.kind === 'gemini'
          ? { system_instruction: messages.find((m) => m.role === 'system') ? { parts: [{ text: messages.find((m) => m.role === 'system')!.content }] } : undefined, contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: { responseMimeType: 'application/json' } }
          : { model: provider.model, messages, temperature: 0.7, max_tokens: 2048 };
    const requestHeaders = headers(provider, apiKey);
    const finalUrl = provider.kind === 'gemini' && apiKey ? `${url}?key=${encodeURIComponent(apiKey)}` : url;
    const response = await fetch(finalUrl, { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`${provider.name} returned HTTP ${response.status}: ${(await response.text()).slice(0, 240)}`);
    const json = await response.json();
    const content = parseContent(provider, json);
    if (!content) throw new Error(`${provider.name} returned an empty response.`);
    return { content, model: provider.model };
}

export class AiProviderService {
    list(): PublicProvider[] { return aiProviderRepository.all(); }
    get(id: string): AiProviderRecord { return aiProviderRepository.get(id); }
    create(input: { name: string; kind: AiProviderKind; baseUrl: string; model: string; apiKey?: string; enabled?: boolean; isDefault?: boolean }) { return aiProviderRepository.create(input); }
    update(id: string, patch: Parameters<typeof aiProviderRepository.update>[1]) { return aiProviderRepository.update(id, patch); }
    remove(id: string) { return aiProviderRepository.remove(id); }

    async chat(messages: ProviderChatMessage[], providerId?: string): Promise<{ content: string; model: string; providerId: string }> {
        const provider = providerId ? aiProviderRepository.get(providerId) : aiProviderRepository.getDefault();
        if (!provider || !provider.enabled) throw new Error('No enabled default AI provider is configured.');
        const result = await request(provider, messages, provider.encryptedApiKey ? aiProviderRepository.secret(provider.id) : undefined);
        aiProviderRepository.update(provider.id, { status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
        return { ...result, providerId: provider.id };
    }

    async listModels(id: string): Promise<string[]> {
        const provider = aiProviderRepository.get(id);
        if (provider.kind === 'ollama') {
            const response = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/api/tags`);
            if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
            const json = await response.json();
            const models = Array.isArray(json?.models) ? json.models.map((m: any) => String(m.name || '')).filter(Boolean) : [];
            aiProviderRepository.update(id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
            return models;
        }
        const response = await fetch(`${normalizeBaseUrl(provider.baseUrl)}/models`, { headers: headers(provider, provider.encryptedApiKey ? aiProviderRepository.secret(id) : undefined) });
        if (!response.ok) throw new Error(`${provider.name} returned HTTP ${response.status}`);
        const json = await response.json();
        const models = Array.isArray(json?.data) ? json.data.map((m: any) => String(m.id || '')).filter(Boolean) : [];
        aiProviderRepository.update(id, { models, status: 'healthy', lastTestAt: new Date().toISOString(), lastError: undefined });
        return models;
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
