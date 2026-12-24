import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { AiProviderRepository } from '../../infrastructure/persistence/ai-provider-repository.js';
import { LlmRoutingRepository } from '../../infrastructure/persistence/llm-routing-repository.js';
import { LlmGateway } from './gateway.js';

type RecordedRequest = { path: string; authorization?: string; model?: string };

let server: http.Server;
let baseUrl = '';
const requests: RecordedRequest[] = [];
const counters = new Map<string, number>();

function listen(): Promise<void> {
    return new Promise((resolve) => {
        server = http.createServer((req, res) => {
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
                let parsed: any = {};
                try { parsed = JSON.parse(body || '{}'); } catch { /* ignore */ }
                requests.push({ path: req.url || '', authorization: req.headers.authorization, model: parsed.model });
                const prefix = (req.url || '').split('/')[1] || '';
                counters.set(prefix, (counters.get(prefix) || 0) + 1);
                const attempt = counters.get(prefix) || 1;
                res.setHeader('Content-Type', 'application/json');
                if (req.url?.endsWith('/models')) {
                    res.end(JSON.stringify({ data: [{ id: 'model-a' }, { id: 'model-b' }] }));
                    return;
                }
                if (prefix === 'fail') {
                    res.statusCode = 503;
                    res.end(JSON.stringify({ error: 'provider down' }));
                    return;
                }
                if (prefix === 'auth' && req.headers.authorization !== 'Bearer secret-key') {
                    res.statusCode = 401;
                    res.end(JSON.stringify({ error: 'unauthorized' }));
                    return;
                }
                if (prefix === 'flaky' && attempt === 1) {
                    res.statusCode = 500;
                    res.end(JSON.stringify({ error: 'transient' }));
                    return;
                }
                if (prefix === 'partial') {
                    res.end(JSON.stringify({ choices: [{ message: { content: 'half a sen' }, finish_reason: 'length' }] }));
                    return;
                }
                res.end(
                    JSON.stringify({
                        model: parsed.model || 'unknown',
                        choices: [{ message: { content: `{"ok":true,"provider":"${prefix}","model":"${parsed.model || ''}"}` }, finish_reason: 'stop' }],
                        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
                    }),
                );
            });
        });
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            if (address && typeof address === 'object') baseUrl = `http://127.0.0.1:${address.port}`;
            resolve();
        });
    });
}

before(async () => {
    process.env.AI_PROVIDER_ENCRYPTION_KEY = 'test-encryption-key';
    await listen();
});

after(() => {
    server.close();
});

function tempDir(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'llm-gateway-'));
}

function build(dir: string) {
    const providers = new AiProviderRepository(path.join(dir, 'providers.json'));
    const routing = new LlmRoutingRepository(path.join(dir, 'routing.json'));
    const successes: Array<{ providerId: string; model: string }> = [];
    const gateway = new LlmGateway({
        providers,
        routing,
        onSuccess: (info) => successes.push({ providerId: info.providerId, model: info.model }),
        sleep: async () => {},
    });
    return { providers, routing, gateway, successes };
}

const MESSAGES = [{ role: 'user' as const, content: 'Write a short script' }];

test('round-robin rotates providers after each success and persists the cursor across restarts', async () => {
    const dir = tempDir();
    const { providers, routing, gateway } = build(dir);
    providers.create({ name: 'P1', kind: 'openai-compatible', baseUrl: `${baseUrl}/p1/v1`, model: 'model-a', priority: 1 });
    providers.create({ name: 'P2', kind: 'openai-compatible', baseUrl: `${baseUrl}/p2/v1`, model: 'model-b', priority: 2 });

    const first = await gateway.complete({ messages: MESSAGES, task: 'script' });
    const second = await gateway.complete({ messages: MESSAGES, task: 'script' });
    assert.equal(first.providerName, 'P1');
    assert.equal(second.providerName, 'P2');
    assert.equal(routing.getCursor(), second.providerId);

    // Simulate an app restart: new gateway over the same persisted files.
    const restarted = build(dir);
    const third = await restarted.gateway.complete({ messages: MESSAGES, task: 'script' });
    assert.equal(third.providerName, 'P1', 'rotation must resume from the persisted cursor, not restart at zero');
});

test('fails over to the next provider and records both attempts in the usage log', async () => {
    const dir = tempDir();
    const { providers, routing, gateway } = build(dir);
    providers.create({ name: 'Broken', kind: 'openai-compatible', baseUrl: `${baseUrl}/fail/v1`, model: 'model-a', priority: 1 });
    providers.create({ name: 'Healthy', kind: 'openai-compatible', baseUrl: `${baseUrl}/p2/v1`, model: 'model-b', priority: 2 });

    const result = await gateway.complete({ messages: MESSAGES, task: 'scene-plan', maxAttempts: 2 });
    assert.equal(result.providerName, 'Healthy');
    assert.equal(result.attempts, 2);
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0].error, /HTTP 503/);

    const snapshot = routing.snapshot(10);
    assert.equal(snapshot.totals.failures, 1);
    assert.equal(snapshot.totals.successes, 1);
    assert.equal(snapshot.entries[0].providerName, 'Healthy');
    assert.equal(snapshot.entries[1].providerName, 'Broken');
    assert.equal(routing.getCursor(), result.providerId);
});

test('sends and stores the secure API key only for the provider that owns it', async () => {
    const dir = tempDir();
    const { providers, gateway } = build(dir);
    const provider = providers.create({
        name: 'Auth',
        kind: 'openai-compatible',
        baseUrl: `${baseUrl}/auth/v1`,
        model: 'model-a',
        apiKey: 'secret-key',
    });
    const result = await gateway.complete({ messages: MESSAGES, task: 'assistant' });
    assert.equal(result.providerId, provider.id);
    assert.equal(requests[requests.length - 1].authorization, 'Bearer secret-key');
    const publicRecord = providers.all().find((item) => item.id === provider.id)!;
    assert.ok(publicRecord.apiKeyHint?.endsWith('key'));
    assert.ok(!JSON.stringify(publicRecord).includes('secret-key'));
});

test('auto routing sends model "auto" to gateways that support it', async () => {
    const dir = tempDir();
    const { providers, routing, gateway } = build(dir);
    providers.create({ name: 'FreeLLMAPI', kind: 'freellmapi', baseUrl: `${baseUrl}/freellmapi/v1`, model: 'some-model', priority: 1 });
    routing.updateSettings({ mode: 'auto-routing' });

    const result = await gateway.complete({ messages: MESSAGES, task: 'metadata' });
    assert.equal(result.model, 'auto');
    assert.equal(requests[requests.length - 1].model, 'auto');
    assert.equal(result.mode, 'auto-routing');
});

test('model rotation inside one provider is independent from provider rotation', async () => {
    const dir = tempDir();
    const { providers, routing, gateway } = build(dir);
    providers.create({
        name: 'Only',
        kind: 'openai-compatible',
        baseUrl: `${baseUrl}/p1/v1`,
        model: 'model-a',
        modelRotation: true,
        priority: 1,
    });
    providers.update(providers.all()[0].id, { models: ['model-a', 'model-b'] });
    routing.updateSettings({ rotateModels: true, mode: 'round-robin' });

    const first = await gateway.complete({ messages: MESSAGES, task: 'script' });
    const second = await gateway.complete({ messages: MESSAGES, task: 'script' });
    assert.equal(first.model, 'model-a');
    assert.equal(second.model, 'model-b');
    assert.equal(providers.get(first.providerId).modelCursor, 0, 'cursor wraps after two models');
    assert.equal(routing.getCursor(), first.providerId, 'provider cursor is unchanged');
});

test('a truncated response is a failure, not a successful generation', async () => {
    const dir = tempDir();
    const { providers, routing, gateway } = build(dir);
    providers.create({ name: 'Partial', kind: 'openai-compatible', baseUrl: `${baseUrl}/partial/v1`, model: 'model-a' });

    await assert.rejects(() => gateway.complete({ messages: MESSAGES, task: 'script', maxAttempts: 1 }), /truncated/);
    const snapshot = routing.snapshot(5);
    assert.equal(snapshot.totals.successes, 0);
    assert.equal(snapshot.totals.failures, 1);
    assert.equal(providers.get(providers.all()[0].id).stats?.failures, 1);
});

test('temporarily excluded providers are skipped and disabling rotation sticks to the default', async () => {
    const dir = tempDir();
    const { providers, routing, gateway } = build(dir);
    const p1 = providers.create({ name: 'Excluded', kind: 'openai-compatible', baseUrl: `${baseUrl}/p1/v1`, model: 'model-a', priority: 1 });
    const p2 = providers.create({ name: 'Fallback', kind: 'openai-compatible', baseUrl: `${baseUrl}/p2/v1`, model: 'model-b', priority: 2, isDefault: true });
    providers.excludeFor(p1.id, 60_000);

    const result = await gateway.complete({ messages: MESSAGES, task: 'script' });
    assert.equal(result.providerId, p2.id);

    routing.updateSettings({ enabled: false });
    const first = await gateway.complete({ messages: MESSAGES, task: 'script' });
    const second = await gateway.complete({ messages: MESSAGES, task: 'script' });
    assert.equal(first.providerId, p2.id);
    assert.equal(second.providerId, p2.id, 'rotation disabled => always the default provider');
});

test('reports a clear error when no provider is enabled', async () => {
    const dir = tempDir();
    const { gateway } = build(dir);
    await assert.rejects(() => gateway.complete({ messages: MESSAGES, task: 'script' }), /No enabled AI provider/);
});
