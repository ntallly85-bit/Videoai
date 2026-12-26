import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mock, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { resolveWorkspacePath } from './shared/runtime/paths.js';

test('video pipeline generates scene-specific local assets and persists progress without network access', { skip: typeof (mock as any).module !== 'function' }, async () => {
    const promptCalls: string[] = [];
    const generationCalls: string[] = [];
    let failGeneration = false;
    const previousNodeEnv = process.env.NODE_ENV;
    const realFetch = globalThis.fetch;
    let networkRequests = 0;
    const publicId = `safe-pipeline-test-${randomUUID().replace(/-/g, '')}`;
    const workspaceDir = resolveWorkspacePath(publicId);
    const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-pipeline-test-'));
    const failurePublicId = `safe-pipeline-failure-${randomUUID().replace(/-/g, '')}`;
    const failureWorkspaceDir = resolveWorkspacePath(failurePublicId);
    const failureOutputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-pipeline-failure-'));
    const fixtureScript = 'A red fox runs along a snowy forest trail.\nA blue bird soars over a quiet lake.';
    assert.equal(fs.existsSync(workspaceDir), false, 'unique fixture workspace must not overwrite existing user data');
    assert.equal(fs.existsSync(failureWorkspaceDir), false, 'unique failure workspace must not overwrite existing user data');

    (mock as any).module('./lib/gen-image', {
        namedExports: {
            buildGenPrompt: (keywords: string[], narration: string, orientation: string) =>
                `fixture prompt: ${keywords.join(', ')} | ${narration} | ${orientation}`,
            generateSceneImage: async (options: { prompt: string; outDir: string; filename: string }) => {
                promptCalls.push(options.prompt);
                generationCalls.push(options.prompt);
                if (failGeneration) throw new Error('fixture generation failure');
                fs.mkdirSync(options.outDir, { recursive: true });
                const fixturePath = path.join(options.outDir, options.filename);
                fs.writeFileSync(fixturePath, Buffer.from(`fixture:${options.prompt}`));
                return fixturePath;
            },
        },
    });
    (mock as any).module('./lib/gen-video', {
        namedExports: {
            buildVideoGenPrompt: () => 'unused fixture video prompt',
            generateSceneVideo: async () => '',
            isVideoGenEnabled: () => false,
        },
    });

    process.env.NODE_ENV = 'development';
    globalThis.fetch = (async () => {
        networkRequests += 1;
        throw new Error('network access is forbidden in this fixture test');
    }) as typeof fetch;

    try {
        const { generateVideo } = await import('./video-generator.js');
        const result = await generateVideo(
            fixtureScript,
            outputDir,
            { publicId, title: 'Local fixture video', orientation: 'landscape' },
        );

        assert.equal(result.success, true, result.error);
        assert.equal(result.metadata?.scenes, 2);
        assert.equal(promptCalls.length, 2);
        assert.notEqual(promptCalls[0], promptCalls[1], 'each scene must receive its own visual prompt');
        assert.equal(networkRequests, 0, 'safe development mode must not issue network requests');

        const sceneData = JSON.parse(fs.readFileSync(path.join(outputDir, 'scene-data.json'), 'utf8'));
        assert.equal(sceneData.scenes.length, 2);
        assert.ok(sceneData.scenes.every((scene: any) => scene.visualStatus === 'completed'));
        assert.ok(sceneData.scenes.every((scene: any) => scene.visualAttempts === 1));
        assert.ok(sceneData.scenes.every((scene: any) => scene.visualOrigin === 'generated'));
        assert.ok(sceneData.scenes.every((scene: any) => scene.visual?.localPath));

        const generatedCount = generationCalls.length;
        const resumed = await generateVideo(
            fixtureScript,
            outputDir,
            { publicId, title: 'Local fixture video', orientation: 'landscape' },
        );
        assert.equal(resumed.success, true, resumed.error);
        assert.equal(generationCalls.length, generatedCount, 'resume must reuse completed generated assets without another generation call');

        failGeneration = true;
        const failedResult = await generateVideo(
            'A silver whale swims through a coral reef.',
            failureOutputDir,
            { publicId: failurePublicId, title: 'Failure fixture', orientation: 'portrait' },
        );
        assert.equal(failedResult.success, false, 'a scene with no generated asset must fail the pipeline');
        const failedSceneData = JSON.parse(fs.readFileSync(path.join(failureOutputDir, 'scene-data.json'), 'utf8'));
        assert.equal(failedSceneData.scenes[0].visualStatus, 'failed');
        assert.equal(failedSceneData.scenes[0].visualAttempts, 3);
        assert.match(failedSceneData.scenes[0].visualError, /fixture generation failure/);
        assert.equal(networkRequests, 0, 'all success, resume, and failure paths must remain network-free');
    } finally {
        globalThis.fetch = realFetch;
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
        fs.rmSync(outputDir, { recursive: true, force: true });
        fs.rmSync(workspaceDir, { recursive: true, force: true });
        fs.rmSync(failureOutputDir, { recursive: true, force: true });
        fs.rmSync(failureWorkspaceDir, { recursive: true, force: true });
    }
});
