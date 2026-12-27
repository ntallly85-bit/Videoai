import express, { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, validateRequest } from '../../lib/validation';
import { requireLocalAccess } from '../../middleware/local-only';
import { NotFoundError } from '../../lib/errors';
import { createMemoryRateLimiter } from '../../middleware/rate-limit';
import * as StoryboardController from './storyboard-controller';
import { assetParamsSchema, projectIdParamsSchema, uploadQuerySchema } from './storyboard-controller';

/**
 * Photo storyboard API. Every route is loopback-only: uploads write to the
 * local disk, so exposing them to the network would be a security regression.
 */
export const storyboardRoutes = Router();

storyboardRoutes.use(requireLocalAccess);
storyboardRoutes.use((_req, _res, next) => {
    // Kill switch: one env var disables the whole photo mode without touching code.
    if (process.env.STORYBOARD_ENABLED === '0') {
        next(new NotFoundError('Storyboard mode is disabled.'));
        return;
    }
    next();
});

const uploadLimiter = createMemoryRateLimiter({ keyPrefix: 'storyboard-upload', max: 120, windowMs: 60_000 });
const renderLimiter = createMemoryRateLimiter({ keyPrefix: 'storyboard-render', max: 20, windowMs: 60_000 });

storyboardRoutes.get('/capabilities', StoryboardController.getCapabilities);
storyboardRoutes.get('/voices', asyncHandler(StoryboardController.voicesHandler));
storyboardRoutes.post(
    '/voices/preview',
    renderLimiter,
    asyncHandler(StoryboardController.voicePreviewHandler),
);

storyboardRoutes.get('/projects', StoryboardController.listAllProjects);
storyboardRoutes.post('/projects', StoryboardController.createProjectHandler);
storyboardRoutes.get(
    '/projects/:projectId',
    validateRequest({ params: projectIdParamsSchema }),
    StoryboardController.getProjectHandler,
);
storyboardRoutes.put(
    '/projects/:projectId',
    validateRequest({ params: projectIdParamsSchema }),
    StoryboardController.updateProjectHandler,
);
storyboardRoutes.delete(
    '/projects/:projectId',
    validateRequest({ params: projectIdParamsSchema }),
    StoryboardController.deleteProjectHandler,
);

storyboardRoutes.post(
    '/projects/:projectId/assets',
    uploadLimiter,
    express.raw({ type: () => true, limit: '26mb' }),
    validateRequest({ params: projectIdParamsSchema, query: uploadQuerySchema }),
    asyncHandler(StoryboardController.uploadImageHandler),
);
storyboardRoutes.post(
    '/projects/:projectId/audio',
    uploadLimiter,
    express.raw({ type: () => true, limit: '41mb' }),
    validateRequest({ params: projectIdParamsSchema, query: uploadQuerySchema }),
    asyncHandler(StoryboardController.uploadAudioHandler),
);
storyboardRoutes.delete(
    '/projects/:projectId/assets/:assetId',
    validateRequest({ params: assetParamsSchema }),
    StoryboardController.deleteAssetHandler,
);
storyboardRoutes.get(
    '/projects/:projectId/assets/:assetId/thumb',
    validateRequest({ params: assetParamsSchema }),
    StoryboardController.assetThumbnailHandler,
);
storyboardRoutes.get(
    '/projects/:projectId/assets/:assetId/file',
    validateRequest({ params: assetParamsSchema }),
    StoryboardController.assetFileHandler,
);
storyboardRoutes.delete(
    '/projects/:projectId/items/:itemId',
    validateRequest({ params: projectIdParamsSchema.extend({ itemId: z.string().regex(/^it_[a-z0-9]{6,40}$/) }) }),
    StoryboardController.deleteItemHandler,
);

storyboardRoutes.post(
    '/projects/:projectId/preview',
    renderLimiter,
    validateRequest({ params: projectIdParamsSchema }),
    asyncHandler(StoryboardController.previewHandler),
);
storyboardRoutes.get(
    '/projects/:projectId/preview.mp4',
    validateRequest({ params: projectIdParamsSchema }),
    StoryboardController.previewFileHandler,
);
storyboardRoutes.post(
    '/projects/:projectId/render',
    renderLimiter,
    validateRequest({ params: projectIdParamsSchema }),
    asyncHandler(StoryboardController.renderHandler),
);
