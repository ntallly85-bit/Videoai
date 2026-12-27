import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS } from '../../constants/config';
import { asyncHandler, validateRequest } from '../../lib/validation';
import { requireLocalAccess } from '../../middleware/local-only';
import { createMemoryRateLimiter } from '../../middleware/rate-limit';
import * as AiController from './ai-controller';
import * as AiProvidersController from './ai-providers-controller';
import * as ElevenLabsController from './elevenlabs-controller';
import * as DirectorController from './director-controller';
import * as VisualIdentityController from './visual-identity-controller';
import * as FilesController from './files-controller';
import * as JobsController from './jobs-controller';
import * as ScenesController from './scenes-controller';
import * as SetupController from './setup-controller';
import * as VideosController from './videos-controller';
import * as VideoDownloadController from './video-download-controller';
import * as SocialDownloadController from './social-download-controller';
import * as FreeVideoController from './free-video-controller';
import * as EditorController from './editor-controller';
import * as DashboardController from './dashboard-controller';
import * as CatalogController from './catalog-controller';
import * as SettingsController from './settings-controller';
import {
    assetFilenameParamsSchema,
    critiqueBodySchema,
    importAssetBodySchema,
    editorOpBodySchema,
    generateScriptBodySchema,
    aiProviderBodySchema,
    aiProviderUpdateSchema,
    providerCredentialBodySchema,
    providerCredentialParamsSchema,
    visualIdentityBodySchema,
    visualIdentityUpdateBodySchema,
    aiProviderReorderSchema,
    aiProviderExcludeSchema,
    aiRoutingUpdateSchema,
    aiCompleteBodySchema,
    settingsStudioPatchSchema,
    settingsEffectiveQuerySchema,
    settingsImportBodySchema,
    presetBodySchema,
    presetUpdateBodySchema,
    projectSettingsBodySchema,
    cloneProjectSettingsSchema,
    directorSettingsUpdateSchema,
    directorPreviewBodySchema,
    jobIdParamsSchema,
    listJobsQuerySchema,
    listVideosQuerySchema,
    catalogIdParamsSchema,
    projectBodySchema,
    projectUpdateBodySchema,
    templateBodySchema,
    templateUpdateBodySchema,
    characterBodySchema,
    characterUpdateBodySchema,
    channelBodySchema,
    channelUpdateBodySchema,
    listFilesQuerySchema,
    pickFileBodySchema,
    refineSceneBodySchema,
    reorderScenesBodySchema,
    restitchBodySchema,
    reviseBodySchema,
    sceneParamsSchema,
    startJobBodySchema,
    updateEnvBodySchema,
    updateSceneBodySchema,
    attachSceneAssetBodySchema,
    videoIdParamsSchema,
    viewFileQuerySchema,
    saveToBodySchema,
    socialDownloadBodySchema,
    elevenLabsCredentialSchema,
} from '../../schemas/api.schemas';

const router = Router();
const createJobLimiter = createMemoryRateLimiter({
    keyPrefix: 'create-job',
    max: RATE_LIMIT_MAX,
    windowMs: RATE_LIMIT_WINDOW_MS,
});
const aiLimiter = createMemoryRateLimiter({
    keyPrefix: 'generate-script',
    max: RATE_LIMIT_MAX,
    windowMs: RATE_LIMIT_WINDOW_MS,
});

/**
 * A provider list cached by the browser carries ids that may no longer exist, so
 * the next PATCH/test fails with "not found". Provider reads are always fresh.
 */
const noStore = (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
};

router.get('/health', asyncHandler(SetupController.healthCheck));
router.get('/videos', validateRequest({ query: listVideosQuerySchema }), asyncHandler(VideosController.getVideos));
router.get('/videos/:videoId/status', validateRequest({ params: videoIdParamsSchema }), asyncHandler(VideosController.getVideoStatus));
router.get('/videos/:videoId/stream', validateRequest({ params: videoIdParamsSchema }), asyncHandler(VideosController.streamVideo));
router.get('/videos/:videoId/download', validateRequest({ params: videoIdParamsSchema }), asyncHandler(VideosController.downloadVideo));
router.get(
    '/videos/:videoId',
    validateRequest({ params: videoIdParamsSchema }),
    asyncHandler(VideosController.getVideoById),
);
router.get('/voices', asyncHandler(AiController.getVoices));
router.get('/ai/providers', requireLocalAccess, noStore, AiProvidersController.listProviders);
router.get('/ai/provider-presets', requireLocalAccess, AiProvidersController.listPresets);
router.get('/ai/providers/presets', requireLocalAccess, AiProvidersController.listProviderPresets);
router.post('/ai/providers/reorder', requireLocalAccess, validateRequest({ body: aiProviderReorderSchema }), AiProvidersController.reorderProviders);
router.post('/ai/providers', requireLocalAccess, validateRequest({ body: aiProviderBodySchema }), AiProvidersController.createProvider);
router.get('/ai/routing', requireLocalAccess, AiProvidersController.getRouting);
router.patch('/ai/routing', requireLocalAccess, validateRequest({ body: aiRoutingUpdateSchema }), AiProvidersController.updateRouting);
router.post('/ai/routing/reset', requireLocalAccess, AiProvidersController.resetRotation);
router.delete('/ai/routing/logs', requireLocalAccess, AiProvidersController.clearUsageLog);
router.post('/ai/complete', requireLocalAccess, aiLimiter, validateRequest({ body: aiCompleteBodySchema }), asyncHandler(AiProvidersController.completePrompt));
router.post('/ai/providers/:id/exclude', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: aiProviderExcludeSchema }), AiProvidersController.excludeProvider);
router.post('/ai/providers/:id/include', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), AiProvidersController.includeProvider);
router.get('/tts/elevenlabs', requireLocalAccess, ElevenLabsController.status);
router.put('/tts/elevenlabs', requireLocalAccess, validateRequest({ body: elevenLabsCredentialSchema }), ElevenLabsController.save);
router.delete('/tts/elevenlabs', requireLocalAccess, ElevenLabsController.remove);
router.post('/tts/elevenlabs/test', requireLocalAccess, asyncHandler(ElevenLabsController.test));
router.get('/tts/elevenlabs/voices', requireLocalAccess, asyncHandler(ElevenLabsController.voices));
router.get('/tts/elevenlabs/models', requireLocalAccess, asyncHandler(ElevenLabsController.models));
router.get('/tts/elevenlabs/usage', requireLocalAccess, asyncHandler(ElevenLabsController.usage));
router.post('/tts/elevenlabs/estimate', requireLocalAccess, ElevenLabsController.estimate);
router.patch('/ai/providers/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: aiProviderUpdateSchema }), AiProvidersController.updateProvider);
router.delete('/ai/providers/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), AiProvidersController.deleteProvider);
router.post('/ai/providers/:id/test', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), asyncHandler(AiProvidersController.testProvider));
router.get('/ai/providers/:id/models', requireLocalAccess, noStore, validateRequest({ params: catalogIdParamsSchema }), asyncHandler(AiProvidersController.listModels));
router.post('/ai/providers/:id/test-image', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), asyncHandler(AiProvidersController.testImageProvider));
router.get('/ai/image-providers', requireLocalAccess, noStore, AiProvidersController.listImageProviders);
router.get('/ai/image-providers/rank', requireLocalAccess, noStore, AiProvidersController.rankImageProviders);
router.post('/ai/providers/:id/image-discovery', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), asyncHandler(AiProvidersController.discoverImageSupport));
router.get('/ai/providers/:id/credentials', requireLocalAccess, noStore, validateRequest({ params: catalogIdParamsSchema }), AiProvidersController.listCredentials);
router.post('/ai/providers/:id/credentials', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: providerCredentialBodySchema }), AiProvidersController.addCredential);
router.delete('/ai/providers/:id/credentials/:credentialId', requireLocalAccess, validateRequest({ params: providerCredentialParamsSchema }), AiProvidersController.removeCredential);
router.get('/visual-identities', requireLocalAccess, VisualIdentityController.listVisualIdentities);
router.post('/visual-identities', requireLocalAccess, validateRequest({ body: visualIdentityBodySchema }), VisualIdentityController.createVisualIdentity);
router.get('/visual-identities/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), VisualIdentityController.getVisualIdentity);
router.patch('/visual-identities/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: visualIdentityUpdateBodySchema }), VisualIdentityController.updateVisualIdentity);
router.delete('/visual-identities/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), VisualIdentityController.deleteVisualIdentity);
router.post('/ai/ollama/discover', requireLocalAccess, validateRequest({ body: z.object({ baseUrl: z.string().trim().url().max(500).optional() }).strict() }), asyncHandler(AiProvidersController.discoverOllama));
router.get('/ai/director/settings', requireLocalAccess, DirectorController.getDirectorSettings);
router.patch('/ai/director/settings', requireLocalAccess, validateRequest({ body: directorSettingsUpdateSchema }), DirectorController.updateDirectorSettings);
router.post('/ai/director/preview', requireLocalAccess, validateRequest({ body: directorPreviewBodySchema }), asyncHandler(DirectorController.previewDirector));
router.get('/ai/director/analytics', requireLocalAccess, DirectorController.getDirectorAnalytics);
router.get('/setup/status', asyncHandler(SetupController.getStatus));
router.get('/overview', requireLocalAccess, asyncHandler(DashboardController.getOverview));
router.get('/device', requireLocalAccess, asyncHandler(DashboardController.getDevice));

router.get(
    '/settings/studio',
    requireLocalAccess,
    SettingsController.getStudioSettings,
);
router.patch(
    '/settings/studio',
    requireLocalAccess,
    validateRequest({ body: settingsStudioPatchSchema }),
    SettingsController.updateStudioSettings,
);
router.put(
    '/settings/studio',
    requireLocalAccess,
    validateRequest({ body: settingsStudioPatchSchema }),
    SettingsController.replaceStudioSettings,
);
router.get(
    '/settings/effective',
    requireLocalAccess,
    validateRequest({ query: settingsEffectiveQuerySchema }),
    SettingsController.getEffectiveSettings,
);
router.get('/settings/export', requireLocalAccess, SettingsController.exportSettings);
router.post(
    '/settings/import',
    requireLocalAccess,
    validateRequest({ body: settingsImportBodySchema }),
    SettingsController.importSettings,
);

router.get('/presets', requireLocalAccess, SettingsController.listPresets);
router.post('/presets', requireLocalAccess, validateRequest({ body: presetBodySchema }), SettingsController.createPreset);
router.get('/presets/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), SettingsController.getPreset);
router.patch('/presets/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: presetUpdateBodySchema }), SettingsController.updatePreset);
router.delete('/presets/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), SettingsController.deletePreset);

router.get('/projects', requireLocalAccess, CatalogController.listProjects);
router.post('/projects', requireLocalAccess, validateRequest({ body: projectBodySchema }), CatalogController.createProject);
router.get('/projects/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.getProject);
router.patch('/projects/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: projectUpdateBodySchema }), CatalogController.updateProject);
router.delete('/projects/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.deleteProject);
router.get('/projects/:id/settings', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), SettingsController.getProjectSettings);
router.patch(
    '/projects/:id/settings',
    requireLocalAccess,
    validateRequest({ params: catalogIdParamsSchema, body: projectSettingsBodySchema }),
    SettingsController.updateProjectSettings,
);
router.delete('/projects/:id/settings', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), SettingsController.clearProjectSettings);
router.post(
    '/projects/:id/settings/clone',
    requireLocalAccess,
    validateRequest({ params: catalogIdParamsSchema, body: cloneProjectSettingsSchema }),
    SettingsController.cloneProjectSettings,
);

router.get('/templates', requireLocalAccess, CatalogController.listTemplates);
router.post('/templates', requireLocalAccess, validateRequest({ body: templateBodySchema }), CatalogController.createTemplate);
router.get('/templates/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.getTemplate);
router.patch('/templates/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: templateUpdateBodySchema }), CatalogController.updateTemplate);
router.delete('/templates/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.deleteTemplate);

router.get('/characters', requireLocalAccess, CatalogController.listCharacters);
router.post('/characters', requireLocalAccess, validateRequest({ body: characterBodySchema }), CatalogController.createCharacter);
router.get('/characters/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.getCharacter);
router.patch('/characters/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: characterUpdateBodySchema }), CatalogController.updateCharacter);
router.delete('/characters/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.deleteCharacter);

router.get('/channels', requireLocalAccess, CatalogController.listChannels);
router.post('/channels', requireLocalAccess, validateRequest({ body: channelBodySchema }), CatalogController.createChannel);
router.get('/channels/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.getChannel);
router.patch('/channels/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema, body: channelUpdateBodySchema }), CatalogController.updateChannel);
router.delete('/channels/:id', requireLocalAccess, validateRequest({ params: catalogIdParamsSchema }), CatalogController.deleteChannel);
router.post(
    '/setup/env',
    requireLocalAccess,
    validateRequest({ body: updateEnvBodySchema }),
    asyncHandler(SetupController.updateEnv),
);
router.get('/jobs', validateRequest({ query: listJobsQuerySchema }), asyncHandler(JobsController.listJobs));
router.get('/jobs/:jobId', validateRequest({ params: jobIdParamsSchema }), asyncHandler(JobsController.getJobStatus));
router.get(
    '/jobs/:jobId/logs',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema }),
    asyncHandler(JobsController.getJobLogs),
);
router.get(
    '/jobs/:jobId/events',
    validateRequest({ params: jobIdParamsSchema }),
    JobsController.streamJobEvents,
);
router.get(
    '/jobs/:jobId/scenes',
    validateRequest({ params: jobIdParamsSchema }),
    asyncHandler(ScenesController.getJobScenes),
);
router.post(
    '/jobs/:jobId/scenes/recover',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema }),
    asyncHandler(ScenesController.recoverJobScenes),
);
router.get(
    '/jobs/:jobId/quality',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema }),
    asyncHandler(ScenesController.getJobQuality),
);
router.post(
    '/jobs/:jobId/scenes/reorder',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema, body: reorderScenesBodySchema }),
    asyncHandler(ScenesController.reorderScenes),
);
router.post(
    '/jobs/:jobId/scenes/:sceneIndex',
    requireLocalAccess,
    validateRequest({ params: sceneParamsSchema, body: updateSceneBodySchema }),
    asyncHandler(ScenesController.updateJobScene),
);
router.post(
    '/jobs/:jobId/scenes/:sceneIndex/asset',
    requireLocalAccess,
    validateRequest({ params: sceneParamsSchema, body: attachSceneAssetBodySchema }),
    asyncHandler(async (req: Request, res: Response) => ScenesController.attachSceneAsset(req, res)),
);
router.delete(
    '/jobs/:jobId/scenes/:sceneIndex/asset',
    requireLocalAccess,
    validateRequest({ params: sceneParamsSchema }),
    asyncHandler(async (req: Request, res: Response) => ScenesController.clearSceneAsset(req, res)),
);
router.post(
    '/jobs/:jobId/scenes/:sceneIndex/render',
    requireLocalAccess,
    validateRequest({ params: sceneParamsSchema }),
    asyncHandler(ScenesController.renderJobScene),
);
router.delete(
    '/jobs/:jobId/scenes/:sceneIndex',
    requireLocalAccess,
    validateRequest({ params: sceneParamsSchema }),
    asyncHandler(ScenesController.deleteScene),
);
router.post(
    '/jobs/:jobId/scenes/:sceneIndex/refine',
    requireLocalAccess,
    validateRequest({ params: sceneParamsSchema, body: refineSceneBodySchema }),
    asyncHandler(ScenesController.refineSceneWithAI),
);
router.post(
    '/jobs/:jobId/critique',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema, body: critiqueBodySchema }),
    asyncHandler(EditorController.critiqueJob),
);
router.post(
    '/jobs/:jobId/revise',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema, body: reviseBodySchema }),
    asyncHandler(EditorController.reviseJobCtrl),
);
router.post(
    '/jobs/:jobId/restitch',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema, body: restitchBodySchema }),
    asyncHandler(EditorController.restitchJob),
);
router.post(
    '/editor/:kind',
    requireLocalAccess,
    validateRequest({ params: z.object({ kind: z.string() }).passthrough(), body: editorOpBodySchema }),
    asyncHandler(EditorController.editorOp),
);
router.post(
    '/jobs/:jobId/confirm',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema }),
    asyncHandler(JobsController.confirmJobRender),
);
router.post(
    '/jobs/:jobId/cancel',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema }),
    asyncHandler(JobsController.cancelJobController),
);
router.post(
    '/jobs/:jobId/retry',
    requireLocalAccess,
    validateRequest({ params: jobIdParamsSchema }),
    asyncHandler(JobsController.retryJobController),
);
router.post(
    '/jobs',
    requireLocalAccess,
    createJobLimiter,
    validateRequest({ body: startJobBodySchema }),
    asyncHandler(JobsController.startJobController),
);
router.post(
    '/ai/generate-script',
    aiLimiter,
    validateRequest({ body: generateScriptBodySchema }),
    asyncHandler(AiController.generateScriptAI),
);
router.post('/video-download/process', requireLocalAccess, asyncHandler(VideoDownloadController.processDownloadRequest));
router.post(
    '/social-download/process',
    requireLocalAccess,
    validateRequest({ body: socialDownloadBodySchema }),
    asyncHandler(SocialDownloadController.processSocialDownloadRequest),
);

router.get('/free-video/sources', requireLocalAccess, asyncHandler(FreeVideoController.sources));
router.get('/free-video/search', requireLocalAccess, asyncHandler(FreeVideoController.search));
router.post('/free-video/download', requireLocalAccess, asyncHandler(FreeVideoController.download));

router.get(
    '/fs/ls',
    requireLocalAccess,
    validateRequest({ query: listFilesQuerySchema }),
    asyncHandler(FilesController.listFiles),
);
router.post(
    '/fs/pick',
    requireLocalAccess,
    validateRequest({ body: pickFileBodySchema }),
    asyncHandler(FilesController.pickFile),
);
router.post(
    '/fs/save-to',
    requireLocalAccess,
    validateRequest({ body: saveToBodySchema }),
    asyncHandler(FilesController.saveTo),
);
router.get('/fs/drives', requireLocalAccess, asyncHandler(FilesController.listDrives));
router.get('/fs/home', requireLocalAccess, asyncHandler(FilesController.getHomeDirs));
router.get('/fs/assets', requireLocalAccess, asyncHandler(FilesController.listGalleryAssets));
router.post(
    '/fs/assets/import',
    requireLocalAccess,
    validateRequest({ body: importAssetBodySchema }),
    asyncHandler(FilesController.importAsset),
);
router.get(
    '/fs/assets/:filename/verify',
    requireLocalAccess,
    validateRequest({ params: assetFilenameParamsSchema }),
    asyncHandler(FilesController.verifyAsset),
);
router.delete(
    '/fs/assets/:filename',
    requireLocalAccess,
    validateRequest({ params: assetFilenameParamsSchema }),
    asyncHandler(FilesController.deleteAsset),
);
router.get(
    '/fs/view',
    requireLocalAccess,
    validateRequest({ query: viewFileQuerySchema }),
    asyncHandler(FilesController.viewFile),
);

export default router;
