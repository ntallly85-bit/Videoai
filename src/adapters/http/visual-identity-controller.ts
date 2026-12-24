import { Request, Response } from 'express';
import { visualIdentityRepository, type VisualIdentityProfile } from '../../lib/visual-identity/index.js';

export const listVisualIdentities = (_req: Request, res: Response) => {
    res.json({ success: true, data: visualIdentityRepository.all() });
};

export const createVisualIdentity = (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    visualIdentityRepository.ensureUniqueName(String(body.name));
    const record = visualIdentityRepository.create({
        ...body,
        kind: 'visual-identity',
    } as unknown as Omit<VisualIdentityProfile, 'id' | 'createdAt' | 'updatedAt'>);
    res.status(201).json({ success: true, data: record });
};

export const getVisualIdentity = (req: Request, res: Response) => {
    res.json({ success: true, data: visualIdentityRepository.get(String(req.params.id)) });
};

export const updateVisualIdentity = (req: Request, res: Response) => {
    const id = String(req.params.id);
    const body = req.body as Record<string, unknown>;
    if (typeof body.name === 'string') visualIdentityRepository.ensureUniqueName(body.name, id);
    res.json({ success: true, data: visualIdentityRepository.update(id, body as Partial<VisualIdentityProfile>) });
};

export const deleteVisualIdentity = (req: Request, res: Response) => {
    visualIdentityRepository.remove(String(req.params.id));
    res.json({ success: true });
};
