import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mock, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { resolveWorkspacePath } from './shared/runtime/paths.js';

// Image generation is the primary per-scene path; the video engine must only be
// attempted when explicitly requested (preferVideo), even when it is available.
test('image generation is primary; the video engine is only used when requested', { skip: typeof (mock as any).module !== 'function' }, async () => {
    let imageCalls = 0;
    let videoCalls = 0;
    const previousNodeEnv = process.env.NODE_ENV;

    (mock as any).module('./lib/gen-image', {
        namedExports: {
            buildGenPrompt: () => 'fixture image prompt',
            generateSceneImage: async (options: { outDir: string; filename: string }) => {
                imageCalls += 1;
                fs.mkdirSync(options.outDir, { recursive: true });
                const fixturePath = path.join(options.outDir, options.filename);
                fs.writeFileSync(fixturePath, Buffer.from('fixture-image'));
                return fixturePath;
            },
        },
    });
    (mock as any).module('./lib/gen-video', {
        namedExports: {
            buildVideoGenPrompt: () => 'fixture video prompt',
            isVideoGenEnabled: () => true,
            generateSceneVideo: async () => {
                videoCalls += 1;
                return '';
            },
        },
    });

    process.env.NODE_ENV = 'development';
    const publicId = `image-primary-${randomUUID().replace(/-/g, '')}`;
    const workspaceDir = resolveWorkspacePath(publicId);
    const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-image-primary-'));
    const requestedPublicId = `video-requested-${randomUUID().replace(/-/g, '')}`;
    const requestedWorkspaceDir = resolveWorkspacePath(requestedPublicId);
    const requestedOutputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-video-requested-'));
    try {
        const { generateVideo } = await import('./video-generator.js');
        const script = 'A red fox runs along a snowy forest trail.';

        const defaultRun = await generateVideo(script, outputDir, { publicId, title: 'Primary', orientation: 'landscape' });
        assert.equal(defaultRun.success, true, defaultRun.error);
        assert.ok(imageCalls >= 1, 'image generation must be used by default');
        assert.equal(videoCalls, 0, 'the video engine must not run unless requested');

        // A fresh workspace so resume does not short-circuit before the video attempt.
        const requestedRun = await generateVideo(script, requestedOutputDir, {
            publicId: requestedPublicId, title: 'Primary', orientation: 'landscape', preferVideo: true,
        });
        assert.equal(requestedRun.success, true, requestedRun.error);
        assert.ok(videoCalls >= 1, 'the video engine must be attempted when explicitly requested');
    } finally {
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
        fs.rmSync(outputDir, { recursive: true, force: true });
        fs.rmSync(workspaceDir, { recursive: true, force: true });
        fs.rmSync(requestedOutputDir, { recursive: true, force: true });
        fs.rmSync(requestedWorkspaceDir, { recursive: true, force: true });
    }
});
