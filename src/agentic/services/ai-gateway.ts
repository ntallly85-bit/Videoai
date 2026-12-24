/**
 * ai-gateway.ts — AI gateway compatibility layer.
 *
 * Supports multiple AI gateways and aggregation platforms:
 * - Cloudflare AI Gateway
 * - Ollama (local)
 * - LiteLLM
 * - OneAPI
 * - ModelScope (魔搭)
 * - AIHubMix
 * - AIML API
 * - EvoLink
 * - Groq
 * - Pollinations AI
 *
 * Identity-preserving: all gateways are OPT-IN via env config.
 * Falls back to direct provider if gateway not configured.
 */

import { logInfo, logWarn } from '../../shared/logging/runtime-logging.js';
import { llmGateway } from '../../services/llm/index.js';

export type GatewayType =
    | 'cloudflare'
    | 'ollama'
    | 'litellm'
    | 'oneapi'
    | 'modelscope'
    | 'aihubmix'
    | 'aimlapi'
    | 'evolink'
    | 'groq'
    | 'pollinations';

export interface GatewayConfig {
    type: GatewayType;
    baseUrl: string;
    apiKey?: string;
    model?: string;
    headers?: Record<string, string>;
}

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export interface ChatResponse {
    content: string;
    model: string;
    usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

const GATEWAY_PRESETS: Record<GatewayType, { baseUrl: string; headers?: Record<string, string> }> = {
    cloudflare: {
        baseUrl: 'https://gateway.ai.cloudflare.com/v1',
        headers: {},
    },
    ollama: {
        baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
    },
    litellm: {
        baseUrl: process.env.LITELLM_BASE_URL || 'http://localhost:4000',
    },
    oneapi: {
        baseUrl: process.env.ONEAPI_BASE_URL || '',
    },
    modelscope: {
        baseUrl: 'https://api-inference.modelscope.cn/v1',
    },
    aihubmix: {
        baseUrl: process.env.AIHUBMIX_BASE_URL || 'https://api.aihubmix.com/v1',
    },
    aimlapi: {
        baseUrl: 'https://api.aimlapi.com/v1',
    },
    evolink: {
        baseUrl: process.env.EVOLINK_BASE_URL || '',
    },
    groq: {
        baseUrl: 'https://api.groq.com/openai/v1',
    },
    pollinations: {
        baseUrl: 'https://text.pollinations.ai',
    },
};

/** Get gateway config from environment */
export function getGatewayConfig(): GatewayConfig | null {
    const type = process.env.AI_GATEWAY_TYPE as GatewayType | undefined;
    if (!type) return null;

    const preset = GATEWAY_PRESETS[type];
    if (!preset) return null;

    return {
        type,
        baseUrl: process.env.AI_GATEWAY_BASE_URL || preset.baseUrl,
        apiKey: process.env.AI_GATEWAY_API_KEY,
        model: process.env.AI_GATEWAY_MODEL,
        headers: preset.headers,
    };
}

/** Check if a gateway is configured */
export function isGatewayConfigured(): boolean {
    return getGatewayConfig() !== null;
}

/** Build headers for gateway request */
function buildHeaders(config: GatewayConfig): Record<string, string> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...config.headers,
    };
    if (config.apiKey) {
        headers['Authorization'] = `Bearer ${config.apiKey}`;
    }
    return headers;
}

/** Build the full API URL for a gateway */
function buildUrl(config: GatewayConfig): string {
    switch (config.type) {
        case 'cloudflare':
            // Cloudflare: https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/openai/chat/completions
            return `${config.baseUrl}/chat/completions`;
        case 'ollama':
            return `${config.baseUrl}/api/chat`;
        case 'pollinations':
            return `${config.baseUrl}/openai/chat/completions`;
        default:
            return `${config.baseUrl}/chat/completions`;
    }
}

/**
 * Send a chat completion request.
 *
 * Unified path: LlmGateway (AI Providers & Models). The AI_GATEWAY_* env vars
 * remain readable through getGatewayConfig() for compatibility, but they no
 * longer bypass the provider registry at request time.
 */
export async function chatCompletion(
    messages: ChatMessage[],
    options: { temperature?: number; max_tokens?: number; model?: string } = {},
): Promise<ChatResponse> {
    const result = await llmGateway.complete({
        task: 'agentic-gateway',
        model: options.model,
        temperature: options.temperature,
        maxTokens: options.max_tokens,
        messages,
    });
    return {
        content: result.content,
        model: result.model,
        usage: result.usage
            ? {
                  prompt_tokens: result.usage.promptTokens ?? 0,
                  completion_tokens: result.usage.completionTokens ?? 0,
                  total_tokens: result.usage.totalTokens ?? 0,
              }
            : undefined,
    };
}

/** List supported gateways */
export function listSupportedGateways(): GatewayType[] {
    return Object.keys(GATEWAY_PRESETS) as GatewayType[];
}

/** Get gateway display name */
export function getGatewayDisplayName(type: GatewayType): string {
    const names: Record<GatewayType, string> = {
        cloudflare: 'Cloudflare AI Gateway',
        ollama: 'Ollama (Local)',
        litellm: 'LiteLLM',
        oneapi: 'OneAPI',
        modelscope: 'ModelScope (魔搭)',
        aihubmix: 'AIHubMix',
        aimlapi: 'AIML API',
        evolink: 'EvoLink',
        groq: 'Groq',
        pollinations: 'Pollinations AI',
    };
    return names[type] || type;
}
