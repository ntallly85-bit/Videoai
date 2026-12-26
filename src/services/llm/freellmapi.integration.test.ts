import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { AiProviderRepository } from '../../infrastructure/persistence/ai-provider-repository.js';
import { LlmRoutingRepository } from '../../infrastructure/persistence/llm-routing-repository.js';
import { AiProviderService } from '../ai-provider.service.js';
import { LlmGateway } from './gateway.js';
import { buildChatHttpRequest, freeLlmApiBaseUrl, providerPreset } from './provider-adapters.js';
import { AgentBrain } from '../../agentic/ai/brain.js';

const UNIFIED_KEY = 'test-unified-key';
const MESSAGES = [{ role: 'user' as const, content: 'Write one sentence.' }];

type Seen = { path: string; authorization?: string; model?: string };
const seen: Seen[] = [];
let server: http.Server;
let baseUrl = '';

function listen(): Promise<void> {
    return new Promise((resolve) => {
        server = http.createServer((req, res) => {
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
                let parsed: any = {};
                try { parsed = JSON.parse(body || '{}'); } catch { /* ignore */ }
                seen.push({ path: req.url || '', authorization: req.headers.authorization, model: parsed.model });
                const bucket = (req.url || '').split('/')[1] || '';
                res.setHeader('Content-Type', 'application/json');

                if (req.url?.endsWith('/models')) {
                    if (bucket === 'unauthorized' || bucket === 'forbidden') {
                        res.statusCode = bucket === 'unauthorized' ? 401 : 403;
                        res.end(JSON.stringify({ error: `bad key ${UNIFIED_KEY}` }));
                        return;
                    }
                    if (req.headers.authorization !== `Bearer ${UNIFIED_KEY}`) {
                        res.statusCode = 401;
                        res.end(JSON.stringify({ error: 'unauthorized' }));
                        return;
                    }
                    res.end(JSON.stringify({ data: [{ id: 'free-model' }, { id: 'auto' }] }));
                    return;
                }

                if (bucket === 'unauthorized') {
                    res.statusCode = 401;
                    res.end(JSON.stringify({ error: `invalid key ${UNIFIED_KEY}` }));
                    return;
                }
                if (bucket === 'forbidden') {
                    res.statusCode = 403;
                    res.end(JSON.stringify({ error: `forbidden ${UNIFIED_KEY}` }));
                    return;
                }
                if (bucket === 'rate') {
                    res.statusCode = 429;
                    res.end(JSON.stringify({ error: 'rate limited' }));
                    return;
                }
                if (bucket === 'server') {
                    res.statusCode = 500;
                    res.end(JSON.stringify({ error: 'upstream failed' }));
                    return;
                }
                if (bucket === 'slow') {
                    const timer = setTimeout(() => {
                        if (!res.writableEnded) res.end(JSON.stringify({ choices: [{ message: { content: 'too late' } }] }));
                    }, 3000);
                    timer.unref();
                    return;
                }
                if (req.headers.authorization !== `Bearer ${UNIFIED_KEY}`) {
                    res.statusCode = 401;
                    res.end(JSON.stringify({ error: 'unauthorized' }));
                    return;
                }
                const content = bucket === 'brain'
                    ? JSON.stringify({ script: 'brain via freellmapi' })
                    : `reply from ${bucket || 'free'}`;
                res.end(JSON.stringify({
                    model: parsed.model || 'free-model',
                    choices: [{ message: { content }, finish_reason: 'stop' }],
                    usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 },
                }));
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

function build() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freellmapi-'));
    const providers = new AiProviderRepository(path.join(dir, 'providers.json'));
    const routing = new LlmRoutingRepository(path.join(dir, 'routing.json'));
    const gateway = new LlmGateway({ providers, routing, sleep: async () => {} });
    return { providers, routing, gateway };
}

function addFree(providers: AiProviderRepository, route: string, extra: Record<string, unknown> = {}) {
    return providers.create({
        name: `FreeLLMAPI ${route}`,
        kind: 'freellmapi',
        baseUrl: `${baseUrl}/${route}/v1`,
        model: 'free-model',
        apiKey: UNIFIED_KEY,
        ...extra,
    });
}

test('FreeLLMAPI defaults to port 3001 (Termux) and stays off the VideoAI portal port', () => {
    const preset = providerPreset('freellmapi');
    assert.ok(preset);
    const url = new URL(preset.baseUrl);
    assert.equal(url.port, '3001');
    assert.doesNotMatch(preset.baseUrl, /:3003(?:\/|$)/);
    assert.match(preset.notes, /3001/);
});

test('FreeLLMAPI base URL honours FREELLMAPI_URL at call time', () => {
    const prev = process.env.FREELLMAPI_URL;
    try {
        process.env.FREELLMAPI_URL = 'http://127.0.0.1:3999/v1';
        assert.equal(freeLlmApiBaseUrl(), 'http://127.0.0.1:3999/v1');
    } finally {
        if (prev === undefined) delete process.env.FREELLMAPI_URL;
        else process.env.FREELLMAPI_URL = prev;
    }
});

test('chat completion sends the unified key as Bearer and returns real content', async () => {
    const { providers, gateway } = build();
    const provider = addFree(providers, 'freellmapi');
    const result = await gateway.complete({ messages: MESSAGES, task: 'freellmapi-chat' });
    assert.equal(result.providerId, provider.id);
    assert.match(result.content, /reply from freellmapi/);
    const call = seen.filter((entry) => entry.path.startsWith('/freellmapi/')).at(-1);
    assert.equal(call?.authorization, `Bearer ${UNIFIED_KEY}`);
    assert.equal(call?.model, 'free-model');
    assert.ok(!JSON.stringify(result).includes(UNIFIED_KEY));
});

test('model discovery sends Bearer auth and stores discovered models', async () => {
    const { providers } = build();
    const provider = addFree(providers, 'freellmapi');
    const service = new AiProviderService(providers);
    const models = await service.listModels(provider.id);
    assert.deepEqual(models, ['free-model', 'auto']);
    const call = seen.filter((entry) => entry.path === '/freellmapi/v1/models').at(-1);
    assert.equal(call?.authorization, `Bearer ${UNIFIED_KEY}`);
});

test('HTTP 401 aborts immediately with a clear message and no provider fallback', async () => {
    const { providers, gateway } = build();
    addFree(providers, 'unauthorized', { priority: 1 });
    addFree(providers, 'healthy', { priority: 2 });
    const healthyBefore = seen.filter((entry) => entry.path.startsWith('/healthy/')).length;
    await assert.rejects(
        () => gateway.complete({ messages: MESSAGES, task: 'auth-test', maxAttempts: 3 }),
        (error: Error) => {
            assert.match(error.message, /HTTP 401/);
            assert.match(error.message, /rejected the API key/);
            assert.match(error.message, /no fallback/);
            assert.ok(!error.message.includes(UNIFIED_KEY));
            return true;
        },
    );
    assert.equal(seen.filter((entry) => entry.path.startsWith('/healthy/')).length, healthyBefore, 'must not fall back on auth failure');
});

test('HTTP 403 aborts immediately as an auth failure', async () => {
    const { providers, gateway } = build();
    addFree(providers, 'forbidden', { priority: 1 });
    addFree(providers, 'healthy', { priority: 2 });
    const healthyBefore = seen.filter((entry) => entry.path.startsWith('/healthy/')).length;
    await assert.rejects(
        () => gateway.complete({ messages: MESSAGES, task: 'auth-test', maxAttempts: 3 }),
        (error: Error) => {
            assert.match(error.message, /HTTP 403/);
            assert.match(error.message, /no fallback/);
            return true;
        },
    );
    assert.equal(seen.filter((entry) => entry.path.startsWith('/healthy/')).length, healthyBefore);
});

for (const status of [429, 500] as const) {
    test(`HTTP ${status} is retryable and falls back to the next provider`, async () => {
        const { providers, gateway } = build();
        addFree(providers, status === 429 ? 'rate' : 'server', { priority: 1 });
        addFree(providers, 'healthy', { priority: 2 });
        const result = await gateway.complete({ messages: MESSAGES, task: 'fallback-test', maxAttempts: 2 });
        assert.equal(result.providerName, 'FreeLLMAPI healthy');
        assert.equal(result.attempts, 2);
        assert.match(result.failures[0].error, new RegExp(`HTTP ${status}`));
    });
}

test('a stalled FreeLLMAPI request times out instead of hanging', async () => {
    const { providers, gateway } = build();
    addFree(providers, 'slow', { timeoutMs: 150 });
    await assert.rejects(
        () => gateway.complete({ messages: MESSAGES, task: 'timeout-test', maxAttempts: 1 }),
        /timed out after 150ms/,
    );
});

test('the unified key never appears in errors or the usage log', async () => {
    const { providers, routing, gateway } = build();
    addFree(providers, 'unauthorized');
    await assert.rejects(() => gateway.complete({ messages: MESSAGES, task: 'redaction-test', maxAttempts: 1 }));
    const log = JSON.stringify(routing.snapshot(10));
    assert.ok(!log.includes(UNIFIED_KEY), 'routing log must not contain the key');
    assert.match(log, /\[REDACTED\]/);
});

test('AgentBrain uses FreeLLMAPI through the same unified gateway', async () => {
    const { providers, gateway } = build();
    addFree(providers, 'brain');
    const brain = new AgentBrain({ gateway });
    const result = await brain.completeJSONTask<{ script: string }>('system', 'prompt', '{"script":"..."}');
    assert.deepEqual(result, { script: 'brain via freellmapi' });
    const call = seen.filter((entry) => entry.path === '/brain/v1/chat/completions').at(-1);
    assert.equal(call?.authorization, `Bearer ${UNIFIED_KEY}`);
});

test('Ollama and OpenRouter presets and request shapes are unchanged', () => {
    assert.equal(providerPreset('ollama')?.baseUrl, 'http://127.0.0.1:11434');
    assert.equal(providerPreset('openrouter')?.baseUrl, 'https://openrouter.ai/api/v1');
    const ollama = buildChatHttpRequest(
        { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
        { model: 'qwen2.5:1.5b', messages: MESSAGES },
    );
    assert.equal(ollama.url, 'http://127.0.0.1:11434/api/chat');
    const free = buildChatHttpRequest(
        { kind: 'freellmapi', baseUrl: 'http://127.0.0.1:3002/v1' },
        { model: 'auto', messages: MESSAGES },
        UNIFIED_KEY,
    );
    assert.equal(free.url, 'http://127.0.0.1:3002/v1/chat/completions');
    assert.equal(free.headers.Authorization, `Bearer ${UNIFIED_KEY}`);
    assert.ok(!free.url.includes(':3001'));
});
