/**
 * Register (or refresh) the FreeLLMAPI gateway in VideoAI's provider store.
 *
 * The API key is read from FREELLMAPI_KEY so it never lands in shell history,
 * source control, or logs. Nothing secret is printed.
 *
 *   export FREELLMAPI_KEY=...            # required
 *   export FREELLMAPI_URL=http://127.0.0.1:3001/v1   # optional
 *   npx tsx scripts/setup-freellmapi.ts --test
 */
import { aiProviderRepository } from '../src/infrastructure/persistence/ai-provider-repository.js';
import { aiProviderService } from '../src/services/ai-provider.service.js';
import { freeLlmApiBaseUrl } from '../src/services/llm/provider-adapters.js';

async function main(): Promise<void> {
    const key = (process.env.FREELLMAPI_KEY || '').trim();
    if (!key) {
        console.error('FREELLMAPI_KEY is required. Export it in the environment; it is never printed or committed.');
        process.exit(1);
    }
    const baseUrl = freeLlmApiBaseUrl().replace(/\/+$/, '');
    const name = process.env.FREELLMAPI_NAME || 'FreeLLMAPI Gateway';
    const model = process.env.FREELLMAPI_MODEL || 'auto';
    const existing = aiProviderRepository.all().find((provider) => provider.kind === 'freellmapi');

    const provider = existing
        ? aiProviderRepository.update(existing.id, { baseUrl, model, apiKey: key, enabled: true })
        : aiProviderRepository.create({
            name,
            kind: 'freellmapi',
            baseUrl,
            model,
            apiKey: key,
            enabled: true,
            isDefault: !aiProviderRepository.all().some((item) => item.isDefault),
        });

    console.log('FreeLLMAPI gateway saved:', JSON.stringify({
        id: provider.id,
        name: provider.name,
        baseUrl: provider.baseUrl,
        hasApiKey: Boolean(provider.hasApiKey),
        isDefault: provider.isDefault,
        action: existing ? 'updated' : 'created',
    }));

    if (!process.argv.includes('--test')) return;
    console.log('Testing the gateway (this spends one real request if the key is valid)...');
    const result = await aiProviderService.test(provider.id);
    console.log('Test result:', JSON.stringify({
        ok: result.ok,
        mode: result.mode,
        model: result.model,
        latencyMs: result.latencyMs,
        reply: result.reply,
        models: result.models,
        error: result.error,
    }));
    if (!result.ok) process.exitCode = 2;
}

main().catch((error) => {
    // Error messages from the service are already secret-redacted.
    console.error('Setup failed:', error instanceof Error ? error.message : String(error));
    process.exit(1);
});
