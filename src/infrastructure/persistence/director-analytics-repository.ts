import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveWorkspacePath } from '../../shared/runtime/paths.js';

export type DirectorAnalyticsEvent = {
    at: string;
    durationMs: number;
    mode: 'ai' | 'heuristic';
    providerId?: string;
    providerName?: string;
    model?: string;
    sceneCount: number;
    directionsReceived: number;
    directionsApplied: number;
    invalidDirections: number;
    fallback: boolean;
    error?: string;
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
};

export type DirectorAnalyticsReport = {
    generatedAt: string;
    totals: {
        runs: number;
        aiRuns: number;
        heuristicRuns: number;
        fallbackRuns: number;
        successfulAiRuns: number;
        failedAiRuns: number;
        averageDurationMs: number;
        totalTokens: number;
        directionsReceived: number;
        directionsApplied: number;
        invalidDirections: number;
    };
    byProvider: { providerId: string; providerName: string; model?: string; runs: number; aiRuns: number; fallbackRuns: number; averageDurationMs: number; totalTokens: number }[];
    recent: DirectorAnalyticsEvent[];
};

const MAX_EVENTS = 500;

export class DirectorAnalyticsRepository {
    constructor(private readonly file: string = resolveWorkspacePath('catalog', 'director-analytics.json')) {}

    all(): DirectorAnalyticsEvent[] {
        if (!fs.existsSync(this.file)) return [];
        try {
            const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            return Array.isArray(parsed) ? parsed.filter((event) => event && typeof event.at === 'string').slice(-MAX_EVENTS) : [];
        } catch {
            return [];
        }
    }

    append(event: DirectorAnalyticsEvent): void {
        const events = [...this.all(), event].slice(-MAX_EVENTS);
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(events, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
    }

    report(limit = 20): DirectorAnalyticsReport {
        const events = this.all();
        const aiEvents = events.filter((event) => event.mode === 'ai');
        const fallbackEvents = events.filter((event) => event.fallback);
        const tokenCount = (event: DirectorAnalyticsEvent) => event.totalTokens ?? ((event.promptTokens ?? 0) + (event.completionTokens ?? 0));
        const average = (items: DirectorAnalyticsEvent[]) => items.length ? Math.round(items.reduce((sum, event) => sum + event.durationMs, 0) / items.length) : 0;
        const providerMap = new Map<string, DirectorAnalyticsReport['byProvider'][number]>();
        for (const event of events.filter((item) => item.providerId)) {
            const key = event.providerId!;
            const current = providerMap.get(key) ?? { providerId: key, providerName: event.providerName ?? key, model: event.model, runs: 0, aiRuns: 0, fallbackRuns: 0, averageDurationMs: 0, totalTokens: 0 };
            current.runs += 1;
            current.aiRuns += event.mode === 'ai' ? 1 : 0;
            current.fallbackRuns += event.fallback ? 1 : 0;
            current.averageDurationMs += event.durationMs;
            current.totalTokens += tokenCount(event);
            providerMap.set(key, current);
        }
        const byProvider = [...providerMap.values()].map((item) => ({ ...item, averageDurationMs: Math.round(item.averageDurationMs / item.runs) }));
        return {
            generatedAt: new Date().toISOString(),
            totals: {
                runs: events.length,
                aiRuns: aiEvents.length,
                heuristicRuns: events.filter((event) => event.mode === 'heuristic').length,
                fallbackRuns: fallbackEvents.length,
                successfulAiRuns: aiEvents.filter((event) => !event.fallback).length,
                failedAiRuns: aiEvents.filter((event) => event.fallback).length,
                averageDurationMs: average(events),
                totalTokens: events.reduce((sum, event) => sum + tokenCount(event), 0),
                directionsReceived: events.reduce((sum, event) => sum + event.directionsReceived, 0),
                directionsApplied: events.reduce((sum, event) => sum + event.directionsApplied, 0),
                invalidDirections: events.reduce((sum, event) => sum + event.invalidDirections, 0),
            },
            byProvider,
            recent: events.slice(-Math.max(1, Math.min(100, limit))).reverse(),
        };
    }
}

export const directorAnalyticsRepository = new DirectorAnalyticsRepository();
