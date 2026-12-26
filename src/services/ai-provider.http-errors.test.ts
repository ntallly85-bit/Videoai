import test from 'node:test';
import assert from 'node:assert/strict';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { AiProviderService } from './ai-provider.service.js';

process.env.NODE_ENV = 'production';

type Row = Record<string, unknown>;

function gateway(over: Row = {}): Row {
    return {
        id: 'gw', name: 'FreeLLMAPI', kind: 'freellmapi', baseUrl: 'http://gw.invalid:3001/v1',
        model: 'auto', enabled: true, credentials: [{ id: 'c1' }], models: [], status: 'unknown',
        hasApiKey: true, createdAt: '', updatedAt: '', ...over,
    };
}

function withRepo(row: Row, handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
    const originalGet = aiProviderRepository.get;
    const originalSecret = aiProviderRepository.secret;
    const originalUpdate = aiProviderRepository.update;
    const originalFetch = (globalThis as any).fetch;
    const calls: { url: string; authorization?: string }[] = [];
    const updates: Row[] = [];
    aiProviderRepository.get = (() => row) as any;
    aiProviderRepository.secret = (() => 'sk-secret-value') as any;
    aiProviderRepository.update = ((_id: string, patch: Row) => { updates.push(patch); return row; }) as any;
    (globalThis as any).fetch = async (input: any, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, authorization: new Headers(init?.headers).get('Authorization') || undefined });
        return handler(url, init);
    };
    return {
        calls, updates,
        restore() {
            aiProviderRepository.get = originalGet;
            aiProviderRepository.secret = originalSecret;
            aiProviderRepository.update = originalUpdate;
            (globalThis as any).fetch = originalFetch;
        },
    };
}

test('listModels maps HTTP errors to actionable messages without leaking the key', async () => {
    const cases: Array<[number, RegExp]> = [
        [401, /401/],
        [403, /403/],
        [404, /404/],
        [429, /429/],
        [500, /500/],
    ];
    for (const [status, pattern] of cases) {
        const ctx = withRepo(gateway(), () => new Response(`upstream said no (key sk-secret-value)`, { status }));
        try {
            await assert.rejects(
                () => new AiProviderService().listModels('gw'),
                (error: Error) => {
                    assert.match(error.message, pattern);
                    assert.ok(!error.message.includes('sk-secret-value'));
                    return true;
                },
            );
        } finally {
            ctx.restore();
        }
    }
});

test('FreeLLMAPI gateway discovery calls {baseUrl}/models with a Bearer key and saves the models', async () => {
    const ctx = withRepo(gateway(), () => new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }, { id: 'llama-3.1-8b' }] }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
    }));
    try {
        const models = await new AiProviderService().listModels('gw');
        assert.deepEqual(models, ['gpt-4o-mini', 'llama-3.1-8b']);
        assert.equal(ctx.calls[0].url, 'http://gw.invalid:3001/v1/models');
        assert.equal(ctx.calls[0].authorization, 'Bearer sk-secret-value');
        assert.deepEqual(ctx.updates.at(-1)?.models, ['gpt-4o-mini', 'llama-3.1-8b']);
        assert.equal(ctx.updates.at(-1)?.status, 'healthy');
    } finally {
        ctx.restore();
    }
});

test('Ollama discovery skips a dead address and succeeds on the next candidate', async () => {
    const originalAll = aiProviderRepository.all;
    const originalCreate = aiProviderRepository.create;
    const originalFetch = (globalThis as any).fetch;
    const previousHost = process.env.OLLAMA_HOST;
    const calls: string[] = [];
    process.env.OLLAMA_HOST = 'http://dead.invalid:11434';
    aiProviderRepository.all = (() => []) as any;
    aiProviderRepository.create = ((input: Row) => ({ ...input, id: 'ollama-new' })) as any;
    (globalThis as any).fetch = async (input: any) => {
        const url = String(input);
        calls.push(url);
        if (url === 'http://127.0.0.1:11434/api/tags') {
            return new Response(JSON.stringify({
                models: [{ name: 'qwen2.5:0.5b', size: 352 * 1024 * 1024, details: { parameter_size: '0.5B', quantization_level: 'Q4_K_M' } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        throw new Error('ECONNREFUSED');
    };
    try {
        const result = await new AiProviderService().discoverOllama();
        assert.equal(result.baseUrl, 'http://127.0.0.1:11434');
        assert.deepEqual(result.models, ['qwen2.5:0.5b']);
        assert.equal(result.modelInfo[0].parameterSize, '0.5B');
        assert.ok(calls.some((url) => url.startsWith('http://dead.invalid:11434')));
        assert.ok(calls.some((url) => url.startsWith('http://127.0.0.1:11434')));
    } finally {
        aiProviderRepository.all = originalAll;
        aiProviderRepository.create = originalCreate;
        (globalThis as any).fetch = originalFetch;
        if (previousHost === undefined) delete process.env.OLLAMA_HOST;
        else process.env.OLLAMA_HOST = previousHost;
    }
});
