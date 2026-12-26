import { Request, Response } from 'express';
import { elevenLabsCredentialsService } from '../../services/elevenlabs-credentials.service.js';

export const status = (_req: Request, res: Response) => res.json({ success: true, data: elevenLabsCredentialsService.status() });
export const save = (req: Request, res: Response) => res.json({ success: true, data: elevenLabsCredentialsService.save(req.body.apiKey) });
export const remove = (_req: Request, res: Response) => res.json({ success: true, data: elevenLabsCredentialsService.remove() });
export const test = async (_req: Request, res: Response) => {
    const result = await elevenLabsCredentialsService.test();
    res.status(result.ok ? 200 : result.status).json({ success: result.ok, data: result, error: result.error });
};
export const voices = async (_req: Request, res: Response) => res.json({ success: true, data: await elevenLabsCredentialsService.voices() });
export const models = async (_req: Request, res: Response) => res.json({ success: true, data: await elevenLabsCredentialsService.models() });
export const usage = async (_req: Request, res: Response) => res.json({ success: true, data: await elevenLabsCredentialsService.usage() });
export const estimate = (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.slice(0, 100000) : '';
    res.json({ success: true, data: elevenLabsCredentialsService.estimate(text) });
};
