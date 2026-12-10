import { Request, Response } from 'express';
import { aiProviderService } from '../../services/ai-provider.service.js';
import { directorSettingsService } from '../../services/director-settings.service.js';
import { directorPreviewService } from '../../services/director-preview.service.js';
import { directorAnalyticsService } from '../../services/director-analytics.service.js';

function settingsPayload() {
    const runtime = directorSettingsService.resolve();
    return {
        settings: directorSettingsService.get(),
        runtime: {
            mode: runtime.mode,
            reason: runtime.mode === 'heuristic' ? runtime.reason : undefined,
            provider: runtime.provider
                ? { id: runtime.provider.id, name: runtime.provider.name, model: runtime.provider.model }
                : null,
        },
        providers: aiProviderService.list().map((provider) => ({
            id: provider.id,
            name: provider.name,
            kind: provider.kind,
            model: provider.model,
            enabled: provider.enabled,
            isDefault: provider.isDefault,
            status: provider.status,
        })),
    };
}

export const getDirectorSettings = (_req: Request, res: Response) => {
    res.json({ success: true, data: settingsPayload() });
};

export const updateDirectorSettings = (req: Request, res: Response) => {
    directorSettingsService.update(req.body);
    res.json({ success: true, data: settingsPayload() });
};

export const previewDirector = async (req: Request, res: Response) => {
    const result = await directorPreviewService.preview(req.body);
    res.json({ success: true, data: result });
};

export const getDirectorAnalytics = (req: Request, res: Response) => {
    const rawLimit = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(rawLimit) ? Math.round(rawLimit) : 20;
    res.json({ success: true, data: directorAnalyticsService.report(limit) });
};
