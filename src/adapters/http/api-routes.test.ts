import { mock, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

afterEach(() => mock.restoreAll());

test('api-routes registers all expected routes', async () => {
    const schemaNames = [
        'assetFilenameParamsSchema',
        'generateScriptBodySchema',
        'jobIdParamsSchema',
        'listJobsQuerySchema',
        'catalogIdParamsSchema',
        'projectBodySchema',
        'projectUpdateBodySchema',
        'templateBodySchema',
        'templateUpdateBodySchema',
        'characterBodySchema',
        'characterUpdateBodySchema',
        'channelBodySchema',
        'channelUpdateBodySchema',
        'listFilesQuerySchema',
        'pickFileBodySchema',
        'refineSceneBodySchema',
        'reorderScenesBodySchema',
        'sceneParamsSchema',
        'startJobBodySchema',
        'updateEnvBodySchema',
        'updateSceneBodySchema',
        'videoIdParamsSchema',
        'viewFileQuerySchema',
        'saveToBodySchema',
        'socialDownloadBodySchema',
        'aiProviderBodySchema',
        'aiProviderUpdateSchema',
        'aiProviderReorderSchema',
        'aiProviderExcludeSchema',
        'aiRoutingUpdateSchema',
        'aiCompleteBodySchema',
        'settingsStudioPatchSchema',
        'settingsEffectiveQuerySchema',
        'settingsImportBodySchema',
        'presetBodySchema',
        'presetUpdateBodySchema',
        'projectSettingsBodySchema',
        'cloneProjectSettingsSchema',
    ];

    const fakeSchema = { parse: (v: unknown) => v, _def: {}, description: 'fake', isNullable: false };

    // --- Mock all dependencies before the module under test is loaded ---
    mock.module('../../constants/config', {
        namedExports: {
            RATE_LIMIT_MAX: 10,
            RATE_LIMIT_WINDOW_MS: 900_000,
        },
    });

    mock.module('../../lib/validation', {
        namedExports: {
            asyncHandler: (fn: unknown) => fn,
            validateRequest: () => (_req: unknown, _res: unknown, next: () => void) => next(),
        },
    });

    mock.module('../../middleware/local-only', {
        namedExports: {
            requireLocalAccess: (_req: unknown, _res: unknown, next: () => void) => next(),
        },
    });

    mock.module('../../middleware/rate-limit', {
        namedExports: {
            createMemoryRateLimiter: () => (_req: unknown, _res: unknown, next: () => void) => next(),
        },
    });

    // Controllers – provide the named exports referenced in api-routes.ts
    mock.module('./ai-controller', {
        namedExports: { getVoices: () => {}, generateScriptAI: () => {} },
    });
    mock.module('./files-controller', {
        namedExports: {
            listFiles: () => {},
            pickFile: () => {},
            saveTo: () => {},
            listDrives: () => {},
            getHomeDirs: () => {},
            listGalleryAssets: () => {},
            importAsset: () => {},
            verifyAsset: () => {},
            deleteAsset: () => {},
            viewFile: () => {},
        },
    });
        mock.module('./jobs-controller', {
        namedExports: {
            listJobs: () => {},
            getJobLogs: () => {},
            streamJobEvents: () => {},
            getJobStatus: () => {},
            confirmJobRender: () => {},
            cancelJobController: () => {},
            retryJobController: () => {},
            startJobController: () => {},
        },
    });
    mock.module('./scenes-controller', {
        namedExports: {
            getJobScenes: () => {},
            recoverJobScenes: () => {},
            getJobQuality: () => {},
            reorderScenes: () => {},
            updateJobScene: () => {},
            renderJobScene: () => {},
            deleteScene: () => {},
            refineSceneWithAI: () => {},
        },
    });
    mock.module('./setup-controller', {
        namedExports: { healthCheck: () => {}, getStatus: () => {}, updateEnv: () => {} },
    });
    mock.module('./videos-controller', {
        namedExports: { getVideos: () => {}, getVideoStatus: () => {}, streamVideo: () => {}, downloadVideo: () => {}, getVideoById: () => {} },
    });
    mock.module('./video-download-controller', {
        namedExports: { processDownloadRequest: () => {} },
    });
    mock.module('./social-download-controller', {
        namedExports: { processSocialDownloadRequest: () => {} },
    });
    mock.module('./free-video-controller', {
        namedExports: { sources: () => {}, search: () => {}, download: () => {} },
    });
    mock.module('./editor-controller', {
        namedExports: { critiqueJob: () => {}, reviseJobCtrl: () => {}, editorOp: () => {}, restitchJob: () => {} },
    });
    mock.module('./dashboard-controller', {
        namedExports: { getOverview: () => {}, getDevice: () => {} },
    });
    mock.module('./catalog-controller', {
        namedExports: {
            listProjects: () => {}, createProject: () => {}, getProject: () => {}, updateProject: () => {}, deleteProject: () => {},
            listTemplates: () => {}, createTemplate: () => {}, getTemplate: () => {}, updateTemplate: () => {}, deleteTemplate: () => {},
            listCharacters: () => {}, createCharacter: () => {}, getCharacter: () => {}, updateCharacter: () => {}, deleteCharacter: () => {},
            listChannels: () => {}, createChannel: () => {}, getChannel: () => {}, updateChannel: () => {}, deleteChannel: () => {},
        },
    });

    // Schemas
    const schemaExports: Record<string, unknown> = {};
    for (const name of schemaNames) {
        schemaExports[name] = fakeSchema;
    }
    mock.module('../../schemas/api.schemas', { namedExports: schemaExports });

    // --- Import the module under test (dynamic – mocks are already registered) ---
    const apiRoutesModule = await import('./api-routes.js');
    const router = (apiRoutesModule as any).default;

    // --- Assertions ---
    assert.ok(router, 'Router should be exported as default');
    assert.ok(Array.isArray(router.stack), 'Router should have a stack array');
    assert.ok(router.stack.length >= 20, `Router should have at least 20 layers (got ${router.stack.length})`);

    // Extract route info from Express Router stack
    interface RouteInfo {
        method: string;
        path: string;
    }

    function extractRoutes(): RouteInfo[] {
        const routes: RouteInfo[] = [];
        for (const layer of router.stack) {
            if (layer.route && typeof layer.route.path === 'string') {
                const methods = Object.keys(layer.route.methods).filter((m) => m !== '_all');
                for (const method of methods) {
                    routes.push({ method: method.toUpperCase(), path: layer.route.path });
                }
            }
        }
        return routes;
    }

    const registered = extractRoutes();

    const expectedRoutes: RouteInfo[] = [
        { method: 'GET', path: '/health' },
        { method: 'GET', path: '/videos' },
        { method: 'GET', path: '/videos/:videoId/status' },
        { method: 'GET', path: '/videos/:videoId/stream' },
        { method: 'GET', path: '/videos/:videoId/download' },
        { method: 'GET', path: '/videos/:videoId' },
        { method: 'GET', path: '/voices' },
        { method: 'GET', path: '/setup/status' },
        { method: 'GET', path: '/overview' },
        { method: 'GET', path: '/device' },
        { method: 'GET', path: '/projects' },
        { method: 'POST', path: '/projects' },
        { method: 'GET', path: '/projects/:id' },
        { method: 'PATCH', path: '/projects/:id' },
        { method: 'DELETE', path: '/projects/:id' },
        { method: 'GET', path: '/templates' },
        { method: 'POST', path: '/templates' },
        { method: 'GET', path: '/templates/:id' },
        { method: 'PATCH', path: '/templates/:id' },
        { method: 'DELETE', path: '/templates/:id' },
        { method: 'GET', path: '/characters' },
        { method: 'POST', path: '/characters' },
        { method: 'GET', path: '/characters/:id' },
        { method: 'PATCH', path: '/characters/:id' },
        { method: 'DELETE', path: '/characters/:id' },
        { method: 'GET', path: '/channels' },
        { method: 'POST', path: '/channels' },
        { method: 'GET', path: '/channels/:id' },
        { method: 'PATCH', path: '/channels/:id' },
        { method: 'DELETE', path: '/channels/:id' },
        { method: 'POST', path: '/setup/env' },
        { method: 'GET', path: '/jobs' },
        { method: 'GET', path: '/jobs/:jobId' },
        { method: 'GET', path: '/jobs/:jobId/logs' },
        { method: 'GET', path: '/jobs/:jobId/events' },
        { method: 'GET', path: '/jobs/:jobId/scenes' },
        { method: 'POST', path: '/jobs/:jobId/scenes/recover' },
        { method: 'GET', path: '/jobs/:jobId/quality' },
        { method: 'POST', path: '/jobs/:jobId/scenes/reorder' },
        { method: 'POST', path: '/jobs/:jobId/scenes/:sceneIndex' },
        { method: 'POST', path: '/jobs/:jobId/scenes/:sceneIndex/render' },
        { method: 'POST', path: '/jobs/:jobId/scenes/:sceneIndex/asset' },
        { method: 'DELETE', path: '/jobs/:jobId/scenes/:sceneIndex/asset' },
        { method: 'DELETE', path: '/jobs/:jobId/scenes/:sceneIndex' },
        { method: 'POST', path: '/jobs/:jobId/scenes/:sceneIndex/refine' },
        { method: 'POST', path: '/jobs/:jobId/confirm' },
        { method: 'POST', path: '/jobs/:jobId/cancel' },
        { method: 'POST', path: '/jobs/:jobId/retry' },
        { method: 'POST', path: '/jobs' },
        { method: 'POST', path: '/ai/generate-script' },
        { method: 'GET', path: '/ai/providers' },
        { method: 'POST', path: '/ai/providers' },
        { method: 'PATCH', path: '/ai/providers/:id' },
        { method: 'DELETE', path: '/ai/providers/:id' },
        { method: 'POST', path: '/ai/providers/:id/test' },
        { method: 'GET', path: '/ai/providers/:id/models' },
        { method: 'POST', path: '/ai/providers/:id/test-image' },
        { method: 'GET', path: '/ai/image-providers' },
        { method: 'GET', path: '/ai/image-providers/rank' },
        { method: 'POST', path: '/ai/providers/:id/image-discovery' },
        { method: 'GET', path: '/ai/provider-presets' },
        { method: 'GET', path: '/ai/providers/:id/credentials' },
        { method: 'POST', path: '/ai/providers/:id/credentials' },
        { method: 'DELETE', path: '/ai/providers/:id/credentials/:credentialId' },
        { method: 'GET', path: '/visual-identities' },
        { method: 'POST', path: '/visual-identities' },
        { method: 'GET', path: '/visual-identities/:id' },
        { method: 'PATCH', path: '/visual-identities/:id' },
        { method: 'DELETE', path: '/visual-identities/:id' },
        { method: 'GET', path: '/tts/elevenlabs' },
        { method: 'PUT', path: '/tts/elevenlabs' },
        { method: 'DELETE', path: '/tts/elevenlabs' },
        { method: 'POST', path: '/tts/elevenlabs/test' },
        { method: 'GET', path: '/tts/elevenlabs/voices' },
        { method: 'GET', path: '/tts/elevenlabs/models' },
        { method: 'GET', path: '/tts/elevenlabs/usage' },
        { method: 'POST', path: '/tts/elevenlabs/estimate' },
        { method: 'GET', path: '/ai/director/analytics' },
        { method: 'POST', path: '/ai/ollama/discover' },
        { method: 'GET', path: '/ai/providers/presets' },
        { method: 'POST', path: '/ai/providers/reorder' },
        { method: 'POST', path: '/ai/providers/:id/exclude' },
        { method: 'POST', path: '/ai/providers/:id/include' },
        { method: 'GET', path: '/ai/routing' },
        { method: 'PATCH', path: '/ai/routing' },
        { method: 'POST', path: '/ai/routing/reset' },
        { method: 'DELETE', path: '/ai/routing/logs' },
        { method: 'POST', path: '/ai/complete' },
        { method: 'GET', path: '/settings/studio' },
        { method: 'PATCH', path: '/settings/studio' },
        { method: 'PUT', path: '/settings/studio' },
        { method: 'GET', path: '/settings/effective' },
        { method: 'GET', path: '/settings/export' },
        { method: 'POST', path: '/settings/import' },
        { method: 'GET', path: '/presets' },
        { method: 'POST', path: '/presets' },
        { method: 'GET', path: '/presets/:id' },
        { method: 'PATCH', path: '/presets/:id' },
        { method: 'DELETE', path: '/presets/:id' },
        { method: 'GET', path: '/projects/:id/settings' },
        { method: 'PATCH', path: '/projects/:id/settings' },
        { method: 'DELETE', path: '/projects/:id/settings' },
        { method: 'POST', path: '/projects/:id/settings/clone' },
        { method: 'GET', path: '/ai/director/settings' },
        { method: 'PATCH', path: '/ai/director/settings' },
        { method: 'POST', path: '/ai/director/preview' },
        { method: 'POST', path: '/video-download/process' },
        { method: 'POST', path: '/social-download/process' },
        { method: 'GET', path: '/free-video/sources' },
        { method: 'GET', path: '/free-video/search' },
        { method: 'POST', path: '/free-video/download' },
        { method: 'GET', path: '/fs/ls' },
        { method: 'POST', path: '/fs/pick' },
        { method: 'POST', path: '/fs/save-to' },
        { method: 'GET', path: '/fs/drives' },
        { method: 'GET', path: '/fs/home' },
        { method: 'GET', path: '/fs/assets' },
        { method: 'POST', path: '/fs/assets/import' },
        { method: 'GET', path: '/fs/assets/:filename/verify' },
        { method: 'DELETE', path: '/fs/assets/:filename' },
        { method: 'GET', path: '/fs/view' },
        { method: 'POST', path: '/jobs/:jobId/critique' },
        { method: 'POST', path: '/jobs/:jobId/revise' },
        { method: 'POST', path: '/jobs/:jobId/restitch' },
        { method: 'POST', path: '/editor/:kind' },
    ];

    // Spot-check essential endpoints
    for (const expected of expectedRoutes) {
        const found = registered.some((r) => r.method === expected.method && r.path === expected.path);
        assert.ok(found, `Route ${expected.method} ${expected.path} should be registered`);
    }

    // Verify all expected routes are registered with the correct count
    assert.equal(
        registered.length,
        expectedRoutes.length,
        `Expected ${expectedRoutes.length} routes but found ${registered.length}`,
    );

    // Verify protected routes apply auth/rate-limit middleware as per-route handlers
    // (api-routes applies these inline per route, not via top-level router.use()).
    const protectedRoutes = router.stack.filter(
        (l: any) => l.route && Array.isArray(l.route.stack) && l.route.stack.length >= 2,
    );
    assert.ok(
        protectedRoutes.length >= 2,
        `Should have at least 2 routes guarded by middleware handlers (got ${protectedRoutes.length})`,
    );
});
