import test from 'node:test';
import assert from 'node:assert/strict';
import { aiProviderRepository } from '../infrastructure/persistence/ai-provider-repository.js';
import { AiProviderService } from './ai-provider.service.js';

test('Model Router prefers enabled Ollama when no default is configured', () => {
    const service = new AiProviderService();
    const local = { id: 'ollama-1', kind: 'ollama', enabled: true, baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:0.5b' } as any;
    const cloud = { id: 'cloud-1', kind: 'groq', enabled: true, baseUrl: 'https://api.groq.com/openai/v1', model: 'llama', isDefault: false } as any;
    const originalAll = aiProviderRepository.all;
    const originalGet = aiProviderRepository.get;
    const originalDefault = aiProviderRepository.getDefault;
    try {
        aiProviderRepository.all = () => [local, cloud] as any;
        aiProviderRepository.getDefault = () => undefined;
        aiProviderRepository.get = (id: string) => id === local.id ? local : cloud;
        assert.equal(service.selectProvider().id, local.id);
        assert.throws(() => {
            aiProviderRepository.all = () => [cloud] as any;
            service.selectProvider();
        }, /No enabled AI provider/);
    } finally {
        aiProviderRepository.all = originalAll;
        aiProviderRepository.get = originalGet;
        aiProviderRepository.getDefault = originalDefault;
    }
});

test('Model Router honors an explicitly configured default provider', () => {
    const service = new AiProviderService();
    const cloud = { id: 'cloud-1', kind: 'groq', enabled: true, isDefault: true } as any;
    const originalGetDefault = aiProviderRepository.getDefault;
    const originalGet = aiProviderRepository.get;
    try {
        aiProviderRepository.getDefault = () => cloud;
        aiProviderRepository.get = () => cloud;
        assert.equal(service.selectProvider().id, cloud.id);
    } finally {
        aiProviderRepository.getDefault = originalGetDefault;
        aiProviderRepository.get = originalGet;
    }
});
