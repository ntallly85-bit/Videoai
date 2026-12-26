import type { AiProviderKind, AiProviderRecord } from '../../infrastructure/persistence/ai-provider-repository.js';

export type LlmChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type LlmUsage = { promptTokens?: number; completionTokens?: number; totalTokens?: number };

export type ProviderPreset = {
    kind: AiProviderKind;
    label: string;
    baseUrl: string;
    model: string;
    supportsModelList: boolean;
    supportsAutoModel: boolean;
    notes: string;
};

/**
 * Local FreeLLMAPI default. Termux runs it on 3001; override with FREELLMAPI_URL
 * (or FREELLMAPI_BASE_URL). This only affects the preset shown when adding a new
 * provider — an existing provider keeps its own saved base URL.
 */
export function freeLlmApiBaseUrl(): string {
    const override = process.env.FREELLMAPI_URL?.trim() || process.env.FREELLMAPI_BASE_URL?.trim();
    return override || 'http://127.0.0.1:3001/v1';
}

/**
 * Known endpoints. FreeLLMAPI (github.com/tashfeenahmed/freellmapi) and
 * OmniRoute (github.com/cheaper-inference/OmniRoute) are two independent
 * self-hosted OpenAI-compatible routers; both expose /v1/chat/completions and
 * /v1/models, and both document `model: "auto"` for their own routing.
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
    {
        kind: 'freellmapi',
        label: 'FreeLLMAPI',
        baseUrl: freeLlmApiBaseUrl(),
        model: 'auto',
        supportsModelList: true,
        supportsAutoModel: true,
        notes: 'Run FreeLLMAPI on port 3001 (Termux default; set FREELLMAPI_URL to override). Paste the unified key from its dashboard.',
    },
    {
        kind: 'freellmapi-extended',
        label: 'FreeLLMAPI Extended',
        baseUrl: 'http://127.0.0.1:3102/v1',
        model: 'auto',
        supportsModelList: true,
        supportsAutoModel: true,
        notes: 'Fork with extra providers. OpenAI-compatible /v1 API; run it on its own port and add its key.',
    },
    {
        kind: 'omniroute',
        label: 'OmniRoute',
        baseUrl: 'http://127.0.0.1:20128/v1',
        model: 'auto',
        supportsModelList: true,
        supportsAutoModel: true,
        notes: 'Self-hosted router on port 20128. Paste the key created in its dashboard.',
    },
    {
        kind: 'free-llm-gateway',
        label: 'Free LLM Gateway',
        baseUrl: 'http://127.0.0.1:3103/v1',
        model: 'auto',
        supportsModelList: true,
        supportsAutoModel: true,
        notes: 'Generic free gateway speaking OpenAI /v1. Use its own port; keys never leave the server.',
    },
    {
        kind: 'freellmpool',
        label: 'freellmpool',
        baseUrl: 'http://127.0.0.1:3104/v1',
        model: 'auto',
        supportsModelList: true,
        supportsAutoModel: true,
        notes: 'Pool-style gateway speaking OpenAI /v1. Set the URL and key from its deployment.',
    },
    {
        kind: 'ollama',
        label: 'Ollama (local)',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen2.5:1.5b',
        supportsModelList: true,
        supportsAutoModel: false,
        notes: 'Local fallback. Listens on /api/chat and /api/tags.',
    },
    {
        kind: 'openai-compatible',
        label: 'OpenAI-compatible endpoint',
        baseUrl: 'http://127.0.0.1:8080/v1',
        model: 'local-model',
        supportsModelList: true,
        supportsAutoModel: false,
        notes: 'LM Studio, llama.cpp, vLLM, LiteLLM and any other /v1 endpoint.',
    },
    {
        kind: 'gemini',
        label: 'Google Gemini',
        baseUrl: 'https://generativelanguage.googleapis.com',
        model: 'gemini-2.5-flash',
        supportsModelList: false,
        supportsAutoModel: false,
        notes: 'Native generateContent API; the key is sent as a query parameter.',
    },
    {
        kind: 'groq',
        label: 'Groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        model: 'llama-3.1-8b-instant',
        supportsModelList: true,
        supportsAutoModel: false,
        notes: 'OpenAI-compatible endpoint.',
    },
    {
        kind: 'openrouter',
        label: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'meta-llama/llama-3.1-8b-instruct:free',
        supportsModelList: true,
        supportsAutoModel: false,
        notes: 'OpenAI-compatible endpoint; free model ids end with :free.',
    },
    {
        kind: 'sambanova',
        label: 'SambaNova',
        baseUrl: 'https://api.sambanova.ai/v1',
        model: 'Meta-Llama-3.1-8B-Instruct',
        supportsModelList: true,
        supportsAutoModel: false,
        notes: 'OpenAI-compatible endpoint.',
    },
    {
        kind: 'cloudflare',
        label: 'Cloudflare Workers AI / AI Gateway',
        baseUrl: 'https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/openai',
        model: '@cf/meta/llama-3.1-8b-instruct',
        supportsModelList: true,
        supportsAutoModel: false,
        notes: 'OpenAI-compatible endpoint. Not verified here; requires a Cloudflare account.',
    },
];

export function providerPreset(kind: AiProviderKind): ProviderPreset | undefined {
    return PROVIDER_PRESETS.find((preset) => preset.kind === kind);
}

export const GATEWAY_KINDS: AiProviderKind[] = [
    'freellmapi',
    'freellmapi-extended',
    'omniroute',
    'free-llm-gateway',
    'freellmpool',
];

export const DIRECT_KINDS: AiProviderKind[] = [
    'ollama',
    'openai-compatible',
    'gemini',
    'groq',
    'openrouter',
    'cloudflare',
    'sambanova',
];

export function isGatewayKind(kind: AiProviderKind): boolean {
    return GATEWAY_KINDS.includes(kind);
}

export function kindSupportsAutoModel(kind: AiProviderKind): boolean {
    return isGatewayKind(kind);
}

export function kindSupportsModelList(kind: AiProviderKind): boolean {
    return providerPreset(kind)?.supportsModelList !== false;
}

function stripTrailingSlash(value: string): string {
    return value.trim().replace(/\/+$/, '');
}

/** Remove a terminal /chat/completions so we can rebuild the URL deterministically. */
export function completionBase(provider: Pick<AiProviderRecord, 'kind' | 'baseUrl'>): string {
    let base = stripTrailingSlash(provider.baseUrl);
    if (/\/chat\/completions$/i.test(base)) base = base.replace(/\/chat\/completions$/i, '');
    if (isGatewayKind(provider.kind)) {
        if (!/\/v\d+$/i.test(base)) base = `${base}/v1`;
    }
    return base;
}

export function modelsUrl(provider: Pick<AiProviderRecord, 'kind' | 'baseUrl'>): string {
    if (provider.kind === 'ollama') return `${stripTrailingSlash(provider.baseUrl)}/api/tags`;
    return `${completionBase(provider)}/models`;
}

export type ChatHttpRequest = {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
};

export type BuildRequestOptions = {
    model: string;
    messages: LlmChatMessage[];
    temperature?: number;
    maxTokens?: number;
    json?: boolean;
};

export function buildChatHttpRequest(
    provider: Pick<AiProviderRecord, 'kind' | 'baseUrl'>,
    options: BuildRequestOptions,
    apiKey?: string,
): ChatHttpRequest {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    if (provider.kind === 'ollama') {
        return {
            url: `${stripTrailingSlash(provider.baseUrl)}/api/chat`,
            headers,
            body: {
                model: options.model,
                messages: options.messages,
                stream: false,
                ...(options.json ? { format: 'json' } : {}),
                options: {
                    temperature: options.temperature ?? 0.7,
                    ...(options.maxTokens ? { num_predict: options.maxTokens } : {}),
                },
            },
        };
    }

    if (provider.kind === 'gemini') {
        const base = stripTrailingSlash(provider.baseUrl);
        const root = base.includes('generativelanguage.googleapis.com') ? base : 'https://generativelanguage.googleapis.com';
        const system = options.messages.find((message) => message.role === 'system');
        return {
            url: `${root}/v1beta/models/${encodeURIComponent(options.model)}:generateContent${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`,
            headers: { 'Content-Type': 'application/json' },
            body: {
                ...(system ? { system_instruction: { parts: [{ text: system.content }] } } : {}),
                contents: options.messages
                    .filter((message) => message.role !== 'system')
                    .map((message) => ({
                        role: message.role === 'assistant' ? 'model' : 'user',
                        parts: [{ text: message.content }],
                    })),
                generationConfig: {
                    temperature: options.temperature ?? 0.7,
                    ...(options.maxTokens ? { maxOutputTokens: options.maxTokens } : {}),
                    ...(options.json ? { responseMimeType: 'application/json' } : {}),
                },
            },
        };
    }

    return {
        url: `${completionBase(provider)}/chat/completions`,
        headers,
        body: {
            model: options.model,
            messages: options.messages,
            temperature: options.temperature ?? 0.7,
            ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
            stream: false,
            ...(options.json ? { response_format: { type: 'json_object' } } : {}),
        },
    };
}

export type ParsedChatResponse = { content: string; model: string; usage?: LlmUsage; finishReason?: string };

/** Parse provider JSON without throwing; returns an error string for unusable payloads. */
export function parseChatResponse(
    provider: Pick<AiProviderRecord, 'kind' | 'model'>,
    json: any,
    requestedModel: string,
): { ok: true; result: ParsedChatResponse } | { ok: false; error: string } {
    if (provider.kind === 'ollama') {
        const content = String(json?.message?.content ?? '').trim();
        if (!content) return { ok: false, error: 'Ollama returned an empty response.' };
        if (json?.done === false) return { ok: false, error: 'Ollama returned an incomplete stream.' };
        const usage: LlmUsage = {
            promptTokens: Number.isFinite(Number(json?.prompt_eval_count)) ? Number(json.prompt_eval_count) : undefined,
            completionTokens: Number.isFinite(Number(json?.eval_count)) ? Number(json.eval_count) : undefined,
        };
        usage.totalTokens =
            usage.promptTokens !== undefined && usage.completionTokens !== undefined
                ? usage.promptTokens + usage.completionTokens
                : undefined;
        return { ok: true, result: { content, model: String(json?.model || requestedModel), usage } };
    }

    if (provider.kind === 'gemini') {
        const candidate = json?.candidates?.[0];
        const content = String(candidate?.content?.parts?.map((part: any) => part?.text || '').join('') ?? '').trim();
        const finishReason = candidate?.finishReason ? String(candidate.finishReason) : undefined;
        if (!content) {
            const blocked = json?.promptFeedback?.blockReason;
            return { ok: false, error: blocked ? `Gemini blocked the request: ${blocked}` : 'Gemini returned an empty response.' };
        }
        if (finishReason === 'MAX_TOKENS') return { ok: false, error: 'Gemini response was truncated (MAX_TOKENS).' };
        if (finishReason === 'SAFETY' || finishReason === 'RECITATION') {
            return { ok: false, error: `Gemini stopped early: ${finishReason}.` };
        }
        const usageMeta = json?.usageMetadata;
        return {
            ok: true,
            result: {
                content,
                model: requestedModel,
                finishReason,
                usage: usageMeta
                    ? {
                          promptTokens: Number(usageMeta.promptTokenCount) || undefined,
                          completionTokens: Number(usageMeta.candidatesTokenCount) || undefined,
                          totalTokens: Number(usageMeta.totalTokenCount) || undefined,
                      }
                    : undefined,
            },
        };
    }

    const choice = json?.choices?.[0];
    const content = String(choice?.message?.content ?? '').trim();
    const finishReason = choice?.finish_reason ? String(choice.finish_reason) : undefined;
    if (!content) {
        return { ok: false, error: 'The provider returned an empty response.' };
    }
    if (finishReason === 'length') {
        return { ok: false, error: 'The provider truncated the response (finish_reason=length).' };
    }
    if (finishReason === 'content_filter') {
        return { ok: false, error: 'The provider filtered the response (content_filter).' };
    }
    const usage = json?.usage
        ? {
              promptTokens: Number.isFinite(Number(json.usage.prompt_tokens)) ? Number(json.usage.prompt_tokens) : undefined,
              completionTokens: Number.isFinite(Number(json.usage.completion_tokens)) ? Number(json.usage.completion_tokens) : undefined,
              totalTokens: Number.isFinite(Number(json.usage.total_tokens)) ? Number(json.usage.total_tokens) : undefined,
          }
        : undefined;
    return { ok: true, result: { content, model: String(json?.model || requestedModel), usage, finishReason } };
}

export function isRetryableStatus(status: number): boolean {
    return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

/** Remove credentials from text that may reach an API response, log, or UI. */
export function redactSecrets(value: string, secrets: Array<string | undefined> = []): string {
    let text = String(value ?? '');
    for (const secret of secrets) {
        if (secret && secret.length >= 4) text = text.split(secret).join('[REDACTED]');
    }
    return text
        .replace(/([?&](?:key|api_key|apikey|apiKey|token)=)[^&\s]+/gi, '$1[REDACTED]')
        .replace(/Bearer\s+[A-Za-z0-9._~+/-]{8,}/gi, 'Bearer [REDACTED]');
}
