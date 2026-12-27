import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mock, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { resolveWorkspacePath } from './shared/runtime/paths.js';

// An image attached in the UI is stored as scene.localAsset. Re-running the
// generation stage re-parses the script, so the attachment must be carried over
// from the saved manifest: the bound scene uses the uploaded file, every other
// scene is generated, and the image engine is never called for the bound scene.
test('a scene attached image survives a generation re-run and skips generation', { skip: typeof (mock as any).module !== 'function' }, async () => {
    let imageCalls = 0;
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
            isVideoGenEnabled: () => false,
            generateSceneVideo: async () => '',
        },
    });

    process.env.NODE_ENV = 'development';
    const publicId = `attached-${randomUUID().replace(/-/g, '')}`;
    const workspaceDir = resolveWorkspacePath(publicId);
    const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-attached-'));
    const attachedName = `attached-${randomUUID().slice(0, 8)}.png`;
    const attachedPath = path.resolve(process.cwd(), 'input', 'visuals', attachedName);
    fs.mkdirSync(path.dirname(attachedPath), { recursive: true });
    // A real 1x1 PNG so the renderer can decode it.
    fs.writeFileSync(
        attachedPath,
        Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            'base64',
        ),
    );

    try {
        fs.writeFileSync(
            path.join(outputDir, 'scene-data.json'),
            JSON.stringify({
                scenes: [{ sceneNumber: 1, voiceoverText: 'A red fox runs along a snowy trail.', localAsset: attachedName }],
                partial: true,
                assetNamespace: 'default',
            }),
        );

        const { generateVideo } = await import('./video-generator.js');
        const script = 'A red fox runs along a snowy trail. Then the fox stops to rest under a pine tree.';
        const run = await generateVideo(script, outputDir, { publicId, title: 'Attached', orientation: 'landscape' });
        assert.equal(run.success, true, run.error);

        const saved = JSON.parse(fs.readFileSync(path.join(outputDir, 'scene-data.json'), 'utf8'));
        assert.ok(saved.scenes.length >= 2, 'the script yields several scenes');
        assert.equal(saved.scenes[0].localAsset, attachedName, 'the attachment is restored from the manifest');
        assert.equal(saved.scenes[0].visualOrigin, 'local', 'the bound scene is produced from the upload');
        assert.equal(imageCalls, saved.scenes.length - 1, 'only the unattached scenes are generated');
        assert.ok(
            saved.scenes.slice(1).every((scene: any) => !scene.localAsset),
            'attaching one image does not bind the other scenes',
        );
    } finally {
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
        fs.rmSync(attachedPath, { force: true });
        fs.rmSync(outputDir, { recursive: true, force: true });
        fs.rmSync(workspaceDir, { recursive: true, force: true });
    }
});
