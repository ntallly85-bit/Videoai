import { Request, Response } from 'express';
import { settingsService } from '../../services/settings.service.js';

export const getStudioSettings = (_req: Request, res: Response) => {
    res.json({ success: true, data: settingsService.getStudio() });
};

export const updateStudioSettings = (req: Request, res: Response) => {
    const settings = settingsService.updateStudio(req.body.settings as Record<string, unknown>);
    res.json({ success: true, data: settings });
};

export const replaceStudioSettings = (req: Request, res: Response) => {
    const settings = settingsService.replaceStudio(req.body.settings);
    res.json({ success: true, data: settings });
};

export const getEffectiveSettings = (req: Request, res: Response) => {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : null;
    const presetId = typeof req.query.presetId === 'string' ? req.query.presetId : null;
    res.json({ success: true, data: settingsService.effective({ projectId, presetId }) });
};

export const exportSettings = (_req: Request, res: Response) => {
    const bundle = settingsService.exportBundle();
    res.setHeader('Content-Disposition', `attachment; filename="videoai-settings-${Date.now()}.json"`);
    res.json({ success: true, data: bundle });
};

export const importSettings = (req: Request, res: Response) => {
    const mode = req.body.mode === 'replace' ? 'replace' : 'merge';
    const result = settingsService.importBundle(req.body.bundle, mode);
    res.json({ success: true, data: result });
};

export const listPresets = (_req: Request, res: Response) => {
    res.json({ success: true, data: settingsService.listPresets() });
};

export const getPreset = (req: Request, res: Response) => {
    res.json({ success: true, data: settingsService.getPreset(String(req.params.id)) });
};

export const createPreset = (req: Request, res: Response) => {
    const preset = settingsService.createPreset(req.body);
    res.status(201).json({ success: true, data: preset });
};

export const updatePreset = (req: Request, res: Response) => {
    const preset = settingsService.updatePreset(String(req.params.id), req.body);
    res.json({ success: true, data: preset });
};

export const deletePreset = (req: Request, res: Response) => {
    settingsService.deletePreset(String(req.params.id));
    res.json({ success: true });
};

export const getProjectSettings = (req: Request, res: Response) => {
    res.json({ success: true, data: settingsService.getProjectSettings(String(req.params.id)) });
};

export const updateProjectSettings = (req: Request, res: Response) => {
    const data = settingsService.updateProjectSettings(
        String(req.params.id),
        req.body.settings as Record<string, unknown>,
        Boolean(req.body.replace),
    );
    res.json({ success: true, data });
};

export const clearProjectSettings = (req: Request, res: Response) => {
    res.json({ success: true, data: settingsService.clearProjectSettings(String(req.params.id)) });
};

export const cloneProjectSettings = (req: Request, res: Response) => {
    const data = settingsService.cloneProjectSettings(String(req.params.id), String(req.body.toProjectId));
    res.json({ success: true, data });
};
