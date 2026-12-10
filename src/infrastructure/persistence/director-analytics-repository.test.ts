import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DirectorAnalyticsRepository } from './director-analytics-repository.js';

test('Director analytics aggregates AI success, fallback, providers and tokens without secrets', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-director-'));
    const repository = new DirectorAnalyticsRepository(path.join(dir, 'director-analytics.json'));
    repository.append({ at: '2026-01-01T00:00:00.000Z', durationMs: 100, mode: 'ai', providerId: 'local-1', providerName: 'Ollama', model: 'qwen', sceneCount: 3, directionsReceived: 3, directionsApplied: 2, invalidDirections: 1, fallback: false, totalTokens: 40 });
    repository.append({ at: '2026-01-01T00:01:00.000Z', durationMs: 300, mode: 'heuristic', sceneCount: 2, directionsReceived: 0, directionsApplied: 0, invalidDirections: 0, fallback: true, error: 'provider timed out', totalTokens: 0 });
    const report = repository.report(10);
    assert.equal(report.totals.runs, 2);
    assert.equal(report.totals.aiRuns, 1);
    assert.equal(report.totals.successfulAiRuns, 1);
    assert.equal(report.totals.fallbackRuns, 1);
    assert.equal(report.totals.averageDurationMs, 200);
    assert.equal(report.totals.directionsApplied, 2);
    assert.equal(report.totals.invalidDirections, 1);
    assert.equal(report.totals.totalTokens, 40);
    assert.deepEqual(report.byProvider[0], { providerId: 'local-1', providerName: 'Ollama', model: 'qwen', runs: 1, aiRuns: 1, fallbackRuns: 0, averageDurationMs: 100, totalTokens: 40 });
    assert.equal(JSON.stringify(report).includes('api-key'), false);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('Director analytics keeps only the most recent bounded events', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-director-'));
    const repository = new DirectorAnalyticsRepository(path.join(dir, 'director-analytics.json'));
    for (let i = 0; i < 505; i += 1) repository.append({ at: new Date(2026, 0, 1, 0, 0, i).toISOString(), durationMs: i, mode: 'heuristic', sceneCount: 1, directionsReceived: 0, directionsApplied: 0, invalidDirections: 0, fallback: false });
    assert.equal(repository.all().length, 500);
    assert.equal(repository.all()[0].durationMs, 5);
    fs.rmSync(dir, { recursive: true, force: true });
});
