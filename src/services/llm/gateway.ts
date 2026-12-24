import { ServiceUnavailableError } from '../../lib/errors.js';
import {
    aiProviderRepository,
    type AiProviderRecord,
    type PublicProvider,
} from '../../infrastructure/persistence/ai-provider-repository.js';
import { studioSettingsRepository } from '../../infrastructure/persistence/studio-settings-repository.js';
import {
    llmRoutingRepository,
    type LlmProviderUsage,
    type LlmRoutingMode,
    type LlmRoutingSettings,
    type LlmRoutingSnapshot,
    type LlmUsageEntry,
} from '../../infrastructure/persistence/llm-routing-repository.js';
import {
    buildChatHttpRequest,
    kindSupportsAutoModel,
    parseChatResponse,
    redactSecrets,
    type LlmChatMessage,
    type LlmUsage,
} from './provider-adapters.js';

export interface LlmProviderStore {
    all(): PublicProvider[];
    get(id: string): AiProviderRecord;
    getDefault?(): AiProviderRecord | undefined;
    secret(id: string): string | undefined;
    recordSuccess(id: string, info: { model: string; latencyMs: number }): void;
    recordFailure(id: string, error: string): void;
    advanceModel(id: string, models: string[]): void;
}

export interface LlmRoutingStore {
    getSettings(): LlmRoutingSettings;
    getCursor(): string | null;
    setCursor(providerId: string): void;
    resetCursor(): void;
    appendEntry(entry: Omit<LlmUsageEntry, 'id' | 'at'>): LlmUsageEntry;
    snapshot(limit?: number): LlmRoutingSnapshot;
    updateSettings(patch: Partial<Omit<LlmRoutingSettings, 'updatedAt'>>): LlmRoutingSettings;
}

export type LlmCompleteRequest = {
    messages: LlmChatMessage[];
    /** Free-form label used in the rotation log, e.g. "script" or "scene-plan". */
    task: string;
    providerId?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
    json?: boolean;
    maxAttempts?: number;
    /** When a providerId is pinned, allow falling back to the rotation on failure (default true). */
    allowFallback?: boolean;
};

export type LlmAttemptFailure = { providerId: string; providerName: string; model: string; error: string };

export type LlmCompleteResult = {
    content: string;
    providerId: string;
    providerName: string;
    providerKind: string;
    model: string;
    mode: LlmRoutingMode;
    attempts: number;
    durationMs: number;
    usage?: LlmUsage;
    failures: LlmAttemptFailure[];
};

export type LlmGatewayDeps = {
    providers?: LlmProviderStore;
    routing?: LlmRoutingStore;
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    timeoutMs?: () => number;
    /** Called after a successful request; defaults to recording the last provider/model in studio settings. */
    onSuccess?: (info: { providerId: string; providerName: string; model: string }) => void;
};

function defaultSleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isExcluded(provider: PublicProvider, now: number): boolean {
    if (!provider.excludedUntil) return false;
    const until = Date.parse(provider.excludedUntil);
    return Number.isFinite(until) && until > now;
}

function errorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
}

export class LlmGateway {
    private readonly providers: LlmProviderStore;
    private readonly routing: LlmRoutingStore;
    private readonly fetchImpl: typeof fetch;
    private readonly sleep: (ms: number) => Promise<void>;
    private readonly timeoutMs: () => number;
    private readonly onSuccess: (info: { providerId: string; providerName: string; model: string }) => void;

    constructor(deps: LlmGatewayDeps = {}) {
        this.providers = deps.providers ?? aiProviderRepository;
        this.routing = deps.routing ?? llmRoutingRepository;
        this.fetchImpl = deps.fetchImpl ?? ((input, init) => fetch(input, init));
        this.sleep = deps.sleep ?? defaultSleep;
        this.timeoutMs = deps.timeoutMs ?? (() => {
            const raw = Number(process.env.AI_PROVIDER_TIMEOUT_MS ?? 60000);
            return Number.isFinite(raw) ? Math.min(300000, Math.max(100, Math.round(raw))) : 60000;
        });
        this.onSuccess = deps.onSuccess ?? ((info) => studioSettingsRepository.setLastUsed(info));
    }

    settings(): LlmRoutingSettings {
        return this.routing.getSettings();
    }

    snapshot(limit = 50): LlmRoutingSnapshot {
        return this.routing.snapshot(limit);
    }

    /** Eligible providers in rotation order, starting after the persisted cursor. */
    rotationOrder(settings = this.routing.getSettings(), now = Date.now()): PublicProvider[] {
        const eligible = this.providers
            .all()
            .filter((provider) => provider.enabled && !isExcluded(provider, now))
            .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999) || a.createdAt.localeCompare(b.createdAt));
        if (!settings.enabled) {
            const preferred = eligible.find((provider) => provider.isDefault) ?? eligible[0];
            return preferred ? [preferred, ...eligible.filter((provider) => provider.id !== preferred.id)] : [];
        }
        const cursor = this.routing.getCursor();
        const index = cursor ? eligible.findIndex((provider) => provider.id === cursor) : -1;
        if (index < 0 || eligible.length < 2) return eligible;
        return [...eligible.slice(index + 1), ...eligible.slice(0, index + 1)];
    }

    resolveModel(
        provider: PublicProvider,
        settings: LlmRoutingSettings,
        explicitModel?: string,
    ): { model: string; rotated: boolean } {
        const usable = this.usableModels(provider);
        if (explicitModel && explicitModel !== 'auto') return { model: explicitModel, rotated: false };
        if (explicitModel === 'auto' && kindSupportsAutoModel(provider.kind)) return { model: 'auto', rotated: false };
        const mode = !provider.routingMode || provider.routingMode === 'inherit' ? settings.mode : provider.routingMode;
        const autoEnabled = kindSupportsAutoModel(provider.kind) && (provider.autoModel || mode === 'auto-routing');
        if (autoEnabled) return { model: 'auto', rotated: false };
        if (settings.rotateModels && provider.modelRotation && usable.length > 1) {
            return { model: usable[(provider.modelCursor ?? 0) % usable.length], rotated: true };
        }
        // A model chosen in the provider page always wins, even before discovery.
        if (provider.model && !provider.excludedModels?.some((model) => model.toLowerCase() === provider.model.toLowerCase())) {
            return { model: provider.model, rotated: false };
        }
        return { model: usable[0] || '', rotated: false };
    }

    /** Models minus the provider's exclusion list; falls back to the configured model when all are excluded. */
    private usableModels(provider: PublicProvider): string[] {
        const excluded = new Set((provider.excludedModels || []).map((model) => model.trim().toLowerCase()));
        const usable = (provider.models || []).filter((model) => !excluded.has(model.trim().toLowerCase()));
        if (usable.length === 0 && provider.model && !excluded.has(provider.model.trim().toLowerCase())) {
            return [provider.model];
        }
        return usable;
    }

    private candidates(
        request: LlmCompleteRequest,
        settings: LlmRoutingSettings,
    ): PublicProvider[] {
        const order = this.rotationOrder(settings);
        if (!request.providerId) return order;
        const providerId = request.providerId;
        let pinned = order.find((provider) => provider.id === providerId);
        if (!pinned) {
            try {
                const record = this.providers.get(providerId);
                pinned = { ...record, hasApiKey: Boolean(record.credentials?.length) };
            } catch {
                pinned = undefined;
            }
        }
        if (!pinned) {
            throw new ServiceUnavailableError('The selected AI provider does not exist.');
        }
        const excluded = pinned.excludedUntil && new Date(pinned.excludedUntil).getTime() > Date.now();
        if (!pinned.enabled || excluded) {
            // Surface the real state instead of silently using another provider.
            throw new ServiceUnavailableError('The selected AI provider is disabled or temporarily excluded.');
        }
        if (request.allowFallback === false) return [pinned];
        const fallbacks = (pinned.fallbackProviderIds || [])
            .map((id) => order.find((provider) => provider.id === id))
            .filter((provider): provider is PublicProvider => Boolean(provider));
        const rest = order.filter(
            (provider) => provider.id !== pinned.id && !fallbacks.some((fallback) => fallback.id === provider.id),
        );
        return [pinned, ...fallbacks, ...rest];
    }

    async complete(request: LlmCompleteRequest): Promise<LlmCompleteResult> {
        const settings = this.routing.getSettings();
        const candidates = this.candidates(request, settings);
        if (candidates.length === 0) {
            throw new ServiceUnavailableError(
                'No enabled AI provider is configured. Add FreeLLMAPI, OmniRoute, Ollama, or another provider in AI Providers & Models.',
            );
        }
        const maxAttempts = Math.max(1, Math.min(10, request.maxAttempts ?? settings.maxAttempts));
        const started = Date.now();
        const failures: LlmAttemptFailure[] = [];
        let totalAttempts = 0;
        let lastError = '';

        outer: for (const provider of candidates) {
            const perProvider =
                (provider.maxAttempts ?? 0) > 0
                    ? (provider.maxAttempts as number)
                    : candidates.length === 1
                      ? maxAttempts
                      : 1;
            const providerAttempts = Math.max(1, Math.min(perProvider, maxAttempts));

            for (let attemptAtProvider = 0; attemptAtProvider < providerAttempts; attemptAtProvider += 1) {
                if (totalAttempts >= maxAttempts) break outer;
                totalAttempts += 1;
                const { model, rotated } = this.resolveModel(provider, settings, request.model);
                if (!model) {
                    lastError = `${provider.name} has no model configured.`;
                    failures.push({ providerId: provider.id, providerName: provider.name, model: '', error: lastError });
                    break;
                }

                const requestStarted = Date.now();
                let apiKey: string | undefined;
                try {
                    apiKey = provider.hasApiKey ? this.providers.secret(provider.id) : undefined;
                    const http = buildChatHttpRequest(
                        provider,
                        {
                            model,
                            messages: request.messages,
                            temperature: request.temperature,
                            maxTokens: request.maxTokens,
                            json: request.json,
                        },
                        apiKey,
                    );
                    const response = await this.fetchWithTimeout(
                        http.url,
                        { method: 'POST', headers: http.headers, body: JSON.stringify(http.body) },
                        this.effectiveTimeout(provider.timeoutMs, settings.requestTimeoutMs),
                    );
                    if (!response.ok) {
                        const text = redactSecrets(await response.text().catch(() => ''), [apiKey]);
                        const httpError = new Error(
                            `${provider.name} returned HTTP ${response.status}${text ? `: ${text.slice(0, 240)}` : ''}`,
                        ) as Error & { status?: number };
                        httpError.status = response.status;
                        throw httpError;
                    }
                    const json = await response.json().catch(() => {
                        throw new Error(`${provider.name} returned invalid JSON.`);
                    });
                    const parsed = parseChatResponse(provider, json, model);
                    if (!parsed.ok) throw new Error(parsed.error);

                    const latencyMs = Date.now() - requestStarted;
                    const durationMs = Date.now() - started;
                    this.providers.recordSuccess(provider.id, {
                        model: model === 'auto' ? provider.model : parsed.result.model || model,
                        latencyMs,
                    });
                    if (rotated) this.providers.advanceModel(provider.id, this.usableModels(provider));
                    if (settings.enabled) this.routing.setCursor(provider.id);
                    try {
                        this.onSuccess({
                            providerId: provider.id,
                            providerName: provider.name,
                            model: parsed.result.model || model,
                        });
                    } catch {
                        /* bookkeeping must never fail a completed generation */
                    }
                    this.routing.appendEntry({
                        task: request.task,
                        ok: true,
                        providerId: provider.id,
                        providerName: provider.name,
                        providerKind: provider.kind,
                        model: parsed.result.model || model,
                        mode: settings.mode,
                        attempts: totalAttempts,
                        durationMs,
                        promptTokens: parsed.result.usage?.promptTokens,
                        completionTokens: parsed.result.usage?.completionTokens,
                        totalTokens: parsed.result.usage?.totalTokens,
                    });

                    return {
                        content: parsed.result.content,
                        providerId: provider.id,
                        providerName: provider.name,
                        providerKind: provider.kind,
                        model: parsed.result.model || model,
                        mode: settings.mode,
                        attempts: totalAttempts,
                        durationMs,
                        usage: parsed.result.usage,
                        failures,
                    };
                } catch (error) {
                    const status = (error as { status?: number }).status;
                    lastError = redactSecrets(errorMessage(error), [apiKey]);
                    failures.push({ providerId: provider.id, providerName: provider.name, model, error: lastError });
                    this.providers.recordFailure(provider.id, lastError);
                    this.routing.appendEntry({
                        task: request.task,
                        ok: false,
                        providerId: provider.id,
                        providerName: provider.name,
                        providerKind: provider.kind,
                        model,
                        mode: settings.mode,
                        attempts: totalAttempts,
                        durationMs: Date.now() - started,
                        error: lastError,
                    });
                    // Auth errors are configuration errors: surface them instead of hiding
                    // them behind another provider's success.
                    if (status === 401 || status === 403) {
                        throw new ServiceUnavailableError(
                            `${provider.name} rejected the API key (HTTP ${status}). Fix it in AI Providers & Models; no fallback was attempted.`,
                            {
                                authFailure: true,
                                providerId: provider.id,
                                statusCode: status,
                                failures: failures.map((failure) => ({ providerId: failure.providerId, error: failure.error })),
                            },
                        );
                    }
                    if (totalAttempts < maxAttempts) await this.sleep(settings.retryDelayMs);
                }
            }
        }

        throw new ServiceUnavailableError(
            failures.length
                ? `All AI provider attempts failed. Last error: ${lastError}`
                : 'All AI provider attempts failed.',
            { failures: failures.map((failure) => ({ providerId: failure.providerId, error: failure.error })) },
        );
    }

    /** Explicit env timeout wins as an emergency cap; otherwise the per-provider then global policy applies. */
    private effectiveTimeout(providerTimeoutMs: number | undefined, policyTimeoutMs: number): number {
        const envTimeout = Number(process.env.AI_PROVIDER_TIMEOUT_MS);
        if (Number.isFinite(envTimeout) && envTimeout >= 100) return envTimeout;
        return providerTimeoutMs || policyTimeoutMs;
    }

    private async fetchWithTimeout(url: string, init: RequestInit, requestedTimeoutMs: number): Promise<Response> {
        const timeoutMs = Math.max(100, requestedTimeoutMs || this.timeoutMs());
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            return await this.fetchImpl(url, { ...init, signal: controller.signal });
        } catch (error) {
            if (controller.signal.aborted) {
                throw new Error(`Request timed out after ${timeoutMs}ms.`);
            }
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

    /** Chat helper that returns the raw text. */
    async chat(messages: LlmChatMessage[], options: Omit<LlmCompleteRequest, 'messages'>): Promise<LlmCompleteResult> {
        return this.complete({ ...options, messages });
    }

    /** Chat helper that extracts a JSON object/array from the answer. */
    async completeJson<T>(request: LlmCompleteRequest): Promise<{ data: T; result: LlmCompleteResult }> {
        const result = await this.complete({ ...request, json: true });
        const match = result.content.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
        if (!match) {
            throw new ServiceUnavailableError(`The provider response did not contain JSON (task: ${request.task}).`);
        }
        try {
            return { data: JSON.parse(match[0]) as T, result };
        } catch {
            throw new ServiceUnavailableError(`The provider response contained invalid JSON (task: ${request.task}).`);
        }
    }

    /** Whether any provider could serve a request right now (used by offline-safe features). */
    hasEligibleProvider(): boolean {
        return this.rotationOrder().length > 0;
    }

    usageByProvider(): LlmProviderUsage[] {
        return this.routing.snapshot(1).perProvider;
    }
}

export const llmGateway = new LlmGateway();
