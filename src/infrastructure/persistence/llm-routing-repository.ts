import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';

export type LlmRoutingMode = 'round-robin' | 'auto-routing';

export type LlmRoutingSettings = {
    /** Master switch for automatic provider rotation. */
    enabled: boolean;
    mode: LlmRoutingMode;
    /** Rotate models inside one provider (separate from provider rotation). */
    rotateModels: boolean;
    /** Total attempts across providers before giving up. */
    maxAttempts: number;
    /** Wait between a failed attempt and the next provider. */
    retryDelayMs: number;
    /** Per-request timeout. */
    requestTimeoutMs: number;
    updatedAt: string;
};

export type LlmUsageEntry = {
    id: string;
    at: string;
    task: string;
    ok: boolean;
    providerId: string;
    providerName: string;
    providerKind: string;
    model: string;
    mode: LlmRoutingMode;
    attempts: number;
    durationMs: number;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    error?: string;
};

export type LlmProviderUsage = {
    providerId: string;
    providerName: string;
    success: number;
    failure: number;
    lastUsedAt?: string;
    lastModel?: string;
    totalDurationMs: number;
};

export type LlmRoutingSnapshot = {
    settings: LlmRoutingSettings;
    cursor: { lastProviderId: string | null; updatedAt: string };
    totals: { requests: number; successes: number; failures: number; totalTokens: number };
    perProvider: LlmProviderUsage[];
    entries: LlmUsageEntry[];
};

const MAX_ENTRIES = 500;

export const DEFAULT_ROUTING_SETTINGS: Omit<LlmRoutingSettings, 'updatedAt'> = {
    enabled: true,
    mode: 'round-robin',
    rotateModels: false,
    maxAttempts: 3,
    retryDelayMs: 500,
    requestTimeoutMs: 60000,
};

function clamp(value: unknown, min: number, max: number, fallback: number): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.round(parsed)));
}

function normalizeSettings(raw: any): LlmRoutingSettings {
    const value = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ROUTING_SETTINGS.enabled,
        mode: value.mode === 'auto-routing' ? 'auto-routing' : 'round-robin',
        rotateModels: typeof value.rotateModels === 'boolean' ? value.rotateModels : DEFAULT_ROUTING_SETTINGS.rotateModels,
        maxAttempts: clamp(value.maxAttempts, 1, 10, DEFAULT_ROUTING_SETTINGS.maxAttempts),
        retryDelayMs: clamp(value.retryDelayMs, 0, 60000, DEFAULT_ROUTING_SETTINGS.retryDelayMs),
        requestTimeoutMs: clamp(value.requestTimeoutMs, 100, 300000, DEFAULT_ROUTING_SETTINGS.requestTimeoutMs),
        updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date(0).toISOString(),
    };
}

function normalizeEntry(raw: any): LlmUsageEntry | undefined {
    if (!raw || typeof raw.id !== 'string' || typeof raw.at !== 'string') return undefined;
    return {
        id: raw.id,
        at: raw.at,
        task: String(raw.task || 'unknown'),
        ok: Boolean(raw.ok),
        providerId: String(raw.providerId || ''),
        providerName: String(raw.providerName || ''),
        providerKind: String(raw.providerKind || ''),
        model: String(raw.model || ''),
        mode: raw.mode === 'auto-routing' ? 'auto-routing' : 'round-robin',
        attempts: Math.max(1, Number(raw.attempts) || 1),
        durationMs: Math.max(0, Number(raw.durationMs) || 0),
        promptTokens: Number.isFinite(Number(raw.promptTokens)) ? Number(raw.promptTokens) : undefined,
        completionTokens: Number.isFinite(Number(raw.completionTokens)) ? Number(raw.completionTokens) : undefined,
        totalTokens: Number.isFinite(Number(raw.totalTokens)) ? Number(raw.totalTokens) : undefined,
        error: typeof raw.error === 'string' ? raw.error.slice(0, 300) : undefined,
    };
}

function emptyState() {
    return {
        settings: { ...DEFAULT_ROUTING_SETTINGS, updatedAt: new Date(0).toISOString() },
        cursor: { lastProviderId: null as string | null, updatedAt: new Date(0).toISOString() },
        entries: [] as LlmUsageEntry[],
    };
}

export class LlmRoutingRepository {
    constructor(private readonly file: string = resolveWorkspacePath('catalog', 'llm-routing.json')) {}

    private read(): ReturnType<typeof emptyState> {
        if (!fs.existsSync(this.file)) return emptyState();
        try {
            const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            const cursor = parsed?.cursor && typeof parsed.cursor === 'object' ? parsed.cursor : {};
            return {
                settings: normalizeSettings(parsed?.settings),
                cursor: {
                    lastProviderId: typeof cursor.lastProviderId === 'string' ? cursor.lastProviderId : null,
                    updatedAt: typeof cursor.updatedAt === 'string' ? cursor.updatedAt : new Date(0).toISOString(),
                },
                entries: Array.isArray(parsed?.entries)
                    ? parsed.entries.map(normalizeEntry).filter((entry: LlmUsageEntry | undefined): entry is LlmUsageEntry => Boolean(entry))
                    : [],
            };
        } catch {
            return emptyState();
        }
    }

    private write(state: ReturnType<typeof emptyState>): void {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const bounded = { ...state, entries: state.entries.slice(-MAX_ENTRIES) };
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(bounded, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
    }

    getSettings(): LlmRoutingSettings {
        return this.read().settings;
    }

    updateSettings(patch: Partial<Omit<LlmRoutingSettings, 'updatedAt'>>): LlmRoutingSettings {
        const state = this.read();
        state.settings = normalizeSettings({
            ...state.settings,
            ...patch,
            updatedAt: new Date().toISOString(),
        });
        this.write(state);
        return state.settings;
    }

    getCursor(): string | null {
        return this.read().cursor.lastProviderId;
    }

    setCursor(providerId: string): void {
        const state = this.read();
        state.cursor = { lastProviderId: providerId, updatedAt: new Date().toISOString() };
        this.write(state);
    }

    resetCursor(): void {
        const state = this.read();
        state.cursor = { lastProviderId: null, updatedAt: new Date().toISOString() };
        this.write(state);
    }

    appendEntry(entry: Omit<LlmUsageEntry, 'id' | 'at'>): LlmUsageEntry {
        const state = this.read();
        const record: LlmUsageEntry = {
            ...entry,
            id: `llm_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
            at: new Date().toISOString(),
        };
        state.entries.push(record);
        this.write(state);
        return record;
    }

    snapshot(limit = 50): LlmRoutingSnapshot {
        const state = this.read();
        const perProvider = new Map<string, LlmProviderUsage>();
        let successes = 0;
        let failures = 0;
        let totalTokens = 0;
        for (const entry of state.entries) {
            const usage =
                perProvider.get(entry.providerId) ||
                {
                    providerId: entry.providerId,
                    providerName: entry.providerName,
                    success: 0,
                    failure: 0,
                    totalDurationMs: 0,
                };
            if (entry.ok) usage.success += 1;
            else usage.failure += 1;
            usage.totalDurationMs += entry.durationMs;
            if (!usage.lastUsedAt || entry.at > usage.lastUsedAt) {
                usage.lastUsedAt = entry.at;
                usage.lastModel = entry.model;
            }
            perProvider.set(entry.providerId, usage);
            if (entry.ok) successes += 1;
            else failures += 1;
            totalTokens += entry.totalTokens || 0;
        }
        return {
            settings: state.settings,
            cursor: state.cursor,
            totals: { requests: state.entries.length, successes, failures, totalTokens },
            perProvider: Array.from(perProvider.values()).sort((a, b) => b.success + b.failure - (a.success + a.failure)),
            entries: state.entries.slice(-Math.max(1, Math.min(limit, MAX_ENTRIES))).reverse(),
        };
    }

    clearUsage(): void {
        const state = this.read();
        state.entries = [];
        this.write(state);
    }
}

export const llmRoutingRepository = new LlmRoutingRepository();
