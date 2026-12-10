import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildPlan } from '../pipeline/plan.js';
import { parseScript } from '../../lib/script-parser.js';
import { directScenes } from './director.js';
import { buildTimelineArtifactsAsync, persistTimelineArtifacts } from './integrate.js';
import { directorSettingsService } from '../../services/director-settings.service.js';
import { directorPreviewService } from '../../services/director-preview.service.js';
import { aiProviderRepository } from '../../infrastructure/persistence/ai-provider-repository.js';

const ARABIC_SCRIPT = `هل تعلم أن الصحراء تخفي كنوزًا؟ [Visual: desert dunes sunrise]
الماء كان أساس الحياة في القوافل القديمة. [Visual: ancient caravan water well]
اليوم تحوّلت تلك الطرق إلى قصص يرويها المسافرون. [Visual: travelers desert night]`;

const DIRECTIONS = [
    { sceneIndex: 0, beat: 'hook', shotSize: 'closeup', cameraMove: 'push-in', pacingSec: 3, reasoning: 'افتتاحية قوية' },
    { sceneIndex: 1, beat: 'build', shotSize: 'wide', cameraMove: 'pan-right', pacingSec: 5, reasoning: 'توسيع المكان' },
    { sceneIndex: 2, beat: 'payoff', shotSize: 'medium', cameraMove: 'pull-out', pacingSec: 6, reasoning: 'خاتمة هادئة' },
];

type MockServer = { url: string; requests: any[]; close: () => Promise<void> };

async function mockDirectorServer(status = 200, directions: unknown[] = DIRECTIONS, hang = false): Promise<MockServer> {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
        let chunks = '';
        req.on('data', (chunk) => (chunks += chunk));
        req.on('end', () => {
            let body: any = {};
            try {
                body = chunks ? JSON.parse(chunks) : {};
            } catch {
                body = {};
            }
            requests.push({ url: req.url, body });
            if (hang) return;
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify(
                    status === 200
                        ? { choices: [{ message: { content: JSON.stringify({ scenes: directions }) } }] }
                        : { error: 'mock provider failure' },
                ),
            );
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    return {
        url: `http://127.0.0.1:${port}/v1`,
        requests,
        close: () =>
            new Promise<void>((resolve) => {
                server.closeAllConnections?.();
                server.close(() => resolve());
            }),
    };
}

function fakeProvider(baseUrl: string) {
    return {
        id: 'ai_mock_director',
        name: 'Mock Director',
        kind: 'openai-compatible' as const,
        baseUrl,
        model: 'mock-director-model',
        enabled: true,
        isDefault: false,
        models: ['mock-director-model'],
        status: 'healthy' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };
}

function installRuntime(provider: ReturnType<typeof fakeProvider>): () => void {
    const originalResolve = directorSettingsService.resolve;
    const originalUpdate = aiProviderRepository.update;
    const originalGet = aiProviderRepository.get;
    directorSettingsService.resolve = (() =>
        ({
            mode: 'ai',
            settings: {
                enabled: true,
                providerId: provider.id,
                hookFirst: true,
                variablePacing: true,
                directionLanguage: 'ar',
                updatedAt: new Date().toISOString(),
            },
            provider,
        }) as never) as typeof directorSettingsService.resolve;
    aiProviderRepository.update = ((id: string, patch: object) => ({ id, ...patch }) as never) as typeof aiProviderRepository.update;
    aiProviderRepository.get = ((id: string) => {
        if (id !== provider.id) throw new Error('AI provider not found.');
        return provider as never;
    }) as typeof aiProviderRepository.get;
    return () => {
        directorSettingsService.resolve = originalResolve;
        aiProviderRepository.update = originalUpdate;
        aiProviderRepository.get = originalGet;
    };
}

test('AI director directions apply to a real Arabic scenario end to end', async () => {
    const mock = await mockDirectorServer();
    const restore = installRuntime(fakeProvider(mock.url));
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'videoai-director-e2e-'));
    try {
        const plan = await buildPlan(
            ARABIC_SCRIPT,
            {
                jobId: 'scenario_ar',
                title: 'كنوز الصحراء',
                orientation: 'portrait',
                voice: 'ar-SA-ZariyahNeural',
                musicQuery: 'ambient lofi',
            },
            parseScript,
        );
        assert.equal(plan.scenes.length, 3);
        assert.match(plan.scenes[0].voiceoverText, /الصحراء/);

        const artifacts = await buildTimelineArtifactsAsync(plan, null, { jCutSec: 0.4, crossfadeSec: 0.5 });
        assert.ok(artifacts);
        assert.equal(artifacts.director?.mode, 'ai');
        assert.equal(artifacts.director?.providerName, 'Mock Director');
        assert.equal(artifacts.beats[0].shotSize, 'closeup');
        assert.equal(artifacts.beats[0].cameraMove, 'push-in');
        assert.equal(artifacts.beats[0].pacingSec, 3);
        assert.equal(artifacts.beats[1].shotSize, 'wide');
        assert.equal(artifacts.beats[1].cameraMove, 'pan-right');
        assert.ok(artifacts.motions[0].zoomTo > 1);
        assert.equal(artifacts.motions[1].panX, 40);
        assert.equal(artifacts.timeline.tracks.length, 6);
        assert.equal(artifacts.valid, true);

        assert.equal(mock.requests.length, 1);
        assert.equal(mock.requests[0].url, '/v1/chat/completions');
        assert.equal(mock.requests[0].body.model, 'mock-director-model');
        const payload = JSON.parse(mock.requests[0].body.messages[1].content);
        assert.equal(payload.language, 'ar');
        assert.equal(payload.scenes.length, 3);
        assert.match(payload.scenes[0].text, /الصحراء/);

        persistTimelineArtifacts(workspace, artifacts);
        const directorJson = JSON.parse(fs.readFileSync(path.join(workspace, 'director.json'), 'utf8'));
        assert.equal(directorJson.director.mode, 'ai');
        assert.equal(directorJson.beats[0].shotSize, 'closeup');
        assert.equal(directorJson.beats[1].cameraMove, 'pan-right');
        const timelineJson = JSON.parse(fs.readFileSync(path.join(workspace, 'timeline.json'), 'utf8'));
        assert.equal(timelineJson.tracks.length, 6);
    } finally {
        restore();
        await mock.close();
        fs.rmSync(workspace, { recursive: true, force: true });
    }
});

test('Arabic question and full-stop marks split a paragraph into directable scenes', async () => {
    const plan = await buildPlan(
        'هل تعلم أن الصحراء تخفي كنوزًا؟ الماء كان أساس الحياة. اليوم تحوّلت الطرق إلى قصص.',
        { jobId: 'scenario_ar_paragraph', title: 'فقرة عربية', musicQuery: 'ambient lofi' },
        parseScript,
    );
    assert.equal(plan.scenes.length, 3);
    assert.match(plan.scenes[0].voiceoverText, /الصحراء/);
    assert.match(plan.scenes[1].voiceoverText, /الماء/);
    assert.match(plan.scenes[2].voiceoverText, /الطرق/);
});

test('AI director falls back to deterministic direction when the scenario provider fails', async () => {
    const mock = await mockDirectorServer(500, []);
    const restore = installRuntime(fakeProvider(mock.url));
    try {
        const plan = await buildPlan(
            ARABIC_SCRIPT,
            { jobId: 'scenario_failure', title: 'فشل المزود', musicQuery: 'ambient lofi' },
            parseScript,
        );
        const artifacts = await buildTimelineArtifactsAsync(plan, null, {});
        assert.ok(artifacts);
        assert.equal(artifacts.director?.mode, 'heuristic');
        assert.match(artifacts.director?.reason ?? '', /500/);
        assert.equal(artifacts.beats.length, 3);
        assert.equal(artifacts.valid, true);
        assert.equal(artifacts.timeline.tracks.length, 6);
    } finally {
        restore();
        await mock.close();
    }
});

test('AI director ignores invalid scenario directions without losing deterministic beats', async () => {
    const mock = await mockDirectorServer(200, [
        { sceneIndex: 0, shotSize: 'extreme-closeup', cameraMove: 'static', pacingSec: 2, reasoning: 'تركيز' },
        { sceneIndex: 1, shotSize: 'invalid', cameraMove: 'teleport', pacingSec: 'fast' },
        { sceneIndex: 99, shotSize: 'closeup' },
    ]);
    const restore = installRuntime(fakeProvider(mock.url));
    try {
        const plan = await buildPlan(
            ARABIC_SCRIPT,
            { jobId: 'scenario_invalid', title: 'توجيه جزئي', musicQuery: 'ambient lofi' },
            parseScript,
        );
        const deterministic = directScenes(plan.scenes.map((scene) => scene.voiceoverText));
        const artifacts = await buildTimelineArtifactsAsync(plan, null, {});
        assert.ok(artifacts);
        assert.equal(artifacts.beats[0].shotSize, 'extreme-closeup');
        assert.equal(artifacts.beats[0].cameraMove, 'static');
        assert.equal(artifacts.beats[1].shotSize, deterministic[1].shotSize);
        assert.equal(artifacts.beats[1].cameraMove, deterministic[1].cameraMove);
        assert.equal(artifacts.beats[1].pacingSec, deterministic[1].pacingSec);
    } finally {
        restore();
        await mock.close();
    }
});

test('AI director times out and falls back when the scenario provider hangs', async () => {
    const mock = await mockDirectorServer(200, DIRECTIONS, true);
    const restore = installRuntime(fakeProvider(mock.url));
    const previousTimeout = process.env.AI_PROVIDER_TIMEOUT_MS;
    process.env.AI_PROVIDER_TIMEOUT_MS = '250';
    try {
        const plan = await buildPlan(
            ARABIC_SCRIPT,
            { jobId: 'scenario_timeout', title: 'مهلة المزود', musicQuery: 'ambient lofi' },
            parseScript,
        );
        const started = Date.now();
        const artifacts = await buildTimelineArtifactsAsync(plan, null, {});
        assert.ok(Date.now() - started < 5000, 'a hung provider must not block the pipeline');
        assert.ok(artifacts);
        assert.equal(artifacts.director?.mode, 'heuristic');
        assert.match(artifacts.director?.reason ?? '', /timed out/);
        assert.equal(artifacts.beats.length, 3);
        assert.equal(artifacts.valid, true);
    } finally {
        if (previousTimeout === undefined) delete process.env.AI_PROVIDER_TIMEOUT_MS;
        else process.env.AI_PROVIDER_TIMEOUT_MS = previousTimeout;
        restore();
        await mock.close();
    }
});

test('director preview runs the real scenario builder without rendering', async () => {
    const mock = await mockDirectorServer();
    const restore = installRuntime(fakeProvider(mock.url));
    try {
        const preview = await directorPreviewService.preview({
            script: ARABIC_SCRIPT,
            title: 'معاينة الصحراء',
            language: 'ar',
        });
        assert.equal(preview.plan.sceneCount, 3);
        assert.match(preview.plan.scenes[0].voiceoverText, /الصحراء/);
        assert.equal(preview.director.mode, 'ai');
        assert.equal(preview.beats[2].pacingSec, 6);
        assert.equal(preview.timeline.trackCount, 6);
        assert.equal(preview.timeline.valid, true);
        assert.equal(mock.requests.length, 1);
    } finally {
        restore();
        await mock.close();
    }
});
