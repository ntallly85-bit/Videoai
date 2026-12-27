import { Request, Response } from 'express';
import { sceneAppService } from '../../application/scene-app.service';
import { toSceneIndex } from './api-helpers';

export const getJobScenes = (req: Request, res: Response) => {
    const data = sceneAppService.getJobScenes(String(req.params.jobId));
    res.status(data.state === 'creating' || data.state === 'not_started' ? 202 : 200)
        .json({ success: true, data });
};

export const recoverJobScenes = async (req: Request, res: Response) => {
    const data = await sceneAppService.recoverJobScenes(String(req.params.jobId));
    res.json({ success: true, data });
};

export const getJobQuality = (req: Request, res: Response) => {
    res.json({ success: true, data: sceneAppService.getJobQuality(String(req.params.jobId)) });
};

export const updateJobScene = async (req: Request, res: Response) => {
    const updatedScene = await sceneAppService.updateScene(
        String(req.params.jobId),
        toSceneIndex(String(req.params.sceneIndex)),
        req.body,
    );
    res.json({ success: true, data: updatedScene });
};

export const attachSceneAsset = (req: Request, res: Response) => {
    const data = sceneAppService.attachSceneAsset(
        String(req.params.jobId),
        toSceneIndex(String(req.params.sceneIndex)),
        req.body as { dataBase64: string; filename?: string },
    );
    res.json({ success: true, data });
};

export const clearSceneAsset = (req: Request, res: Response) => {
    const data = sceneAppService.clearSceneAsset(
        String(req.params.jobId),
        toSceneIndex(String(req.params.sceneIndex)),
    );
    res.json({ success: true, data });
};

export const reorderScenes = async (req: Request, res: Response) => {
    const { fromIndex, toIndex } = req.body as { fromIndex: number; toIndex: number };
    const scenes = await sceneAppService.reorderScenes(String(req.params.jobId), fromIndex, toIndex);
    res.json({ success: true, data: scenes });
};

export const deleteScene = async (req: Request, res: Response) => {
    const scenes = await sceneAppService.deleteScene(
        String(req.params.jobId),
        toSceneIndex(String(req.params.sceneIndex)),
    );
    res.json({ success: true, data: scenes });
};

export const refineSceneWithAI = async (req: Request, res: Response) => {
    const { instruction } = req.body as { instruction: string };
    const updatedScene = await sceneAppService.refineScene(
        String(req.params.jobId),
        toSceneIndex(String(req.params.sceneIndex)),
        instruction,
    );
    res.json({ success: true, data: updatedScene });
};

export const renderJobScene = async (req: Request, res: Response) => {
    const artifact = await sceneAppService.renderScene(
        String(req.params.jobId),
        toSceneIndex(String(req.params.sceneIndex)),
    );
    res.json({ success: true, data: artifact });
};
