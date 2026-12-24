import { Request, Response } from 'express';
import { aiProviderService } from '../../services/ai-provider.service.js';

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
    const models = await aiProviderService.listModels(String(req.params.id));
    res.json({ success: true, data: models });
};

export const testImageProvider = async (req: Request, res: Response) => {
    const result = await aiProviderService.testImage(String(req.params.id));
    res.status(result.ok ? 200 : 502).json({ success: result.ok, data: result, error: result.error });
};

export const discoverOllama = async (req: Request, res: Response) => {
    const result = await aiProviderService.discoverOllama(typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : undefined);
    res.json({ success: true, data: result });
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
