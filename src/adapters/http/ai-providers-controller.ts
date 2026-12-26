import { Request, Response } from 'express';
import { aiProviderService } from '../../services/ai-provider.service.js';
import { imageProvidersService } from '../../services/image-providers.service.js';
import { llmGateway } from '../../services/llm/index.js';
import { DIRECT_KINDS, GATEWAY_KINDS, PROVIDER_PRESETS } from '../../services/llm/provider-adapters.js';
import { settingsService } from '../../services/settings.service.js';

export const listProviders = (_req: Request, res: Response) => {
    res.json({ success: true, data: aiProviderService.list() });
};

export const createProvider = (req: Request, res: Response) => {
    const provider = aiProviderService.create(req.body);
    res.status(201).json({ success: true, data: provider });
};

export const updateProvider = (req: Request, res: Response) => {
    const provider = aiProviderService.update(String(req.params.id), req.body);
    res.json({ success: true, data: provider });
};

export const deleteProvider = (req: Request, res: Response) => {
    aiProviderService.remove(String(req.params.id));
    res.json({ success: true });
};

export const testProvider = async (req: Request, res: Response) => {
    const result = await aiProviderService.test(String(req.params.id));
    res.status(result.ok ? 200 : 502).json({ success: result.ok, data: result, error: result.error });
};

export const listModels = async (req: Request, res: Response) => {
    try {
        const models = await aiProviderService.listModels(String(req.params.id));
        res.json({ success: true, data: models });
    } catch (error) {
        // Keep the provider's actionable status message (401/403/404/429/5xx) visible.
        const message = error instanceof Error ? error.message : String(error);
        res.status(502).json({ success: false, error: message, code: 'models_unavailable' });
    }
};

export const testImageProvider = async (req: Request, res: Response) => {
    const result = await aiProviderService.testImage(String(req.params.id));
    res.status(result.ok ? 200 : 502).json({ success: result.ok, data: result, error: result.error });
};

/** Read-only unified image providers across FreeLLMAPI + VideoAI (no keys returned). */
export const listImageProviders = (_req: Request, res: Response) => {
    res.json({ success: true, data: imageProvidersService.list() });
};

/** Smart image-provider order; paid fallbacks are only included with consent. */
export const rankImageProviders = (req: Request, res: Response) => {
    const flag = String(req.query.allowPaidFallback ?? '');
    const allowPaidFallback = flag === '1' || flag.toLowerCase() === 'true';
    res.json({ success: true, data: imageProvidersService.rank({ allowPaidFallback }) });
};

/** Free, GET-only discovery of a router's image capability (never generates). */
export const discoverImageSupport = async (req: Request, res: Response) => {
    const result = await imageProvidersService.discover(String(req.params.id));
    res.json({ success: true, data: result });
};

export const discoverOllama = async (req: Request, res: Response) => {
    try {
        const result = await aiProviderService.discoverOllama(typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : undefined);
        res.json({ success: true, data: result });
    } catch (error) {
        // Surface the actionable message (addresses tried + Termux hint) instead of a generic 500.
        const message = error instanceof Error ? error.message : String(error);
        res.status(502).json({ success: false, error: message, code: 'ollama_unreachable' });
    }
};

export const listPresets = (_req: Request, res: Response) => {
    res.json({ success: true, data: aiProviderService.presets() });
};

export const listCredentials = (req: Request, res: Response) => {
    res.json({ success: true, data: aiProviderService.listCredentials(String(req.params.id)) });
};

export const addCredential = (req: Request, res: Response) => {
    const credential = aiProviderService.addCredential(
        String(req.params.id),
        String(req.body.apiKey),
        typeof req.body.label === 'string' ? req.body.label : undefined,
    );
    res.status(201).json({ success: true, data: credential });
};

export const removeCredential = (req: Request, res: Response) => {
    aiProviderService.removeCredential(String(req.params.id), String(req.params.credentialId));
    res.json({ success: true });
};

export const listProviderPresets = (_req: Request, res: Response) => {
    res.json({
        success: true,
        data: {
            presets: PROVIDER_PRESETS,
            groups: { gateways: GATEWAY_KINDS, direct: DIRECT_KINDS },
        },
    });
};

export const reorderProviders = (req: Request, res: Response) => {
    res.json({ success: true, data: aiProviderService.reorder(req.body.ids as string[]) });
};

export const excludeProvider = (req: Request, res: Response) => {
    const minutes = typeof req.body?.minutes === 'number' ? req.body.minutes : 30;
    res.json({ success: true, data: aiProviderService.exclude(String(req.params.id), minutes) });
};

export const includeProvider = (req: Request, res: Response) => {
    res.json({ success: true, data: aiProviderService.include(String(req.params.id)) });
};

export const getRouting = (_req: Request, res: Response) => {
    res.json({ success: true, data: aiProviderService.routing() });
};

export const updateRouting = (req: Request, res: Response) => {
    const settings = aiProviderService.updateRouting(req.body);
    res.json({ success: true, data: { settings, snapshot: aiProviderService.routing() } });
};

export const resetRotation = (_req: Request, res: Response) => {
    res.json({ success: true, data: aiProviderService.resetRotation() });
};

export const clearUsageLog = (_req: Request, res: Response) => {
    aiProviderService.clearUsage();
    res.json({ success: true });
};

/** Real generation through the unified gateway: proves the engine path, not just the connection. */
export const completePrompt = async (req: Request, res: Response) => {
    const body = req.body as {
        prompt: string;
        system?: string;
        providerId?: string;
        model?: string;
        json?: boolean;
        maxTokens?: number;
    };
    const messages = [
        ...(body.system ? [{ role: 'system' as const, content: body.system }] : []),
        { role: 'user' as const, content: body.prompt },
    ];
    const result = await llmGateway.complete({
        task: 'settings-test',
        messages,
        providerId: body.providerId,
        model: body.model,
        json: body.json,
        maxTokens: body.maxTokens ?? 512,
    });
    settingsService.recordLastUsed({
        providerId: result.providerId,
        providerName: result.providerName,
        model: result.model,
    });
    res.json({ success: true, data: result });
};
