import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SceneAppService, sceneArtifactKey } from './scene-app.service.js';

test('scene artifact key is stable and changes when editable inputs change', () => {
    const base = { voiceoverText: 'مشهد أول', localAsset: 'input/a.png', audioPath: 'audio/a.wav' };
    const first = sceneArtifactKey(base, 0, 'ffmpeg');
    const same = sceneArtifactKey({ ...base }, 0, 'ffmpeg');
    const changed = sceneArtifactKey({ ...base, voiceoverText: 'مشهد معدل' }, 0, 'ffmpeg');
    assert.deepEqual(first, same);
    assert.equal(first.sceneId, 'scene-1');
    assert.notEqual(first.scriptFingerprint, changed.scriptFingerprint);
    assert.equal(first.rendererKind, 'ffmpeg');
});

function setup(jobOverrides: Record<string, unknown> = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-scenes-'));
    const outputDir = path.join(root, 'output');
    fs.mkdirSync(outputDir, { recursive: true });
    const job: any = {
        id: 'job-1', status: 'processing', phase: 'generate', stage: 'scenes', progress: 10,
        message: 'Preparing scenes', startTime: Date.now(), updatedAt: Date.now(), cancelRequested: false,
        retryCount: 0, title: 'Test', request: { title: 'Test', script: 'A local scene script with enough content.', options: {} },
        ...jobOverrides,
    };
    const service = new SceneAppService({
        getJob: () => job,
        resolveStorage: () => ({
            jobId: 'job-1', publicId: 'public-1', kind: 'legacy', outputDir, workspaceDir: root,
            renderDir: outputDir, metadataFile: path.join(outputDir, 'scene-data.json'),
            planPath: path.join(root, 'plan.json'), sceneDataPath: path.join(outputDir, 'scene-data.json'),
            sceneDataCandidates: [path.join(outputDir, 'scene-data.json'), path.join(root, 'fallback.json')],
            directorPath: path.join(root, 'director.json'),
        }),
    } as any);
    return { root, outputDir, job, service };
}

test('scene reads distinguish generation states and read a valid fallback candidate', () => {
    const { root, outputDir, job, service } = setup();
    try {
        assert.equal(service.getJobScenes('job-1').state, 'creating');
        job.stage = 'queued';
        assert.equal(service.getJobScenes('job-1').state, 'not_started');
        job.status = 'failed';
        assert.equal(service.getJobScenes('job-1').state, 'failed');
        job.status = 'completed';
        assert.equal(service.getJobScenes('job-1').state, 'missing');
        const fallback = path.join(root, 'fallback.json');
        fs.writeFileSync(fallback, JSON.stringify({ scenes: [{ voiceoverText: 'kept' }] }));
        const loaded = service.getJobScenes('job-1');
        assert.equal(loaded.state, 'saved');
        assert.equal(loaded.scenes[0].voiceoverText, 'kept');
        assert.equal(fs.existsSync(path.join(outputDir, 'scene-data.json')), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('scene structure can be rebuilt locally from the stored source script', async () => {
    const { root, outputDir, service } = setup({ status: 'completed', phase: 'completed', stage: 'completed' });
    try {
        const restored = await service.recoverJobScenes('job-1');
        assert.equal(restored.state, 'saved');
        assert.equal(restored.recovered, true);
        assert.ok(restored.scenes.length > 0);
        assert.ok(fs.existsSync(path.join(outputDir, 'scene-data.json')));
        assert.equal(JSON.parse(fs.readFileSync(path.join(outputDir, 'scene-data.json'), 'utf8')).recoveredFrom, 'stored-script');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
