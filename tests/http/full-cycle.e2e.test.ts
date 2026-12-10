import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { expressApp } from '../../src/app';
import { resolveProjectPath, resolveWorkspacePath } from '../../src/shared/runtime/paths';

const RUN_FULL = process.env.RUN_FULL_PIPELINE_E2E === '1';
const fixtureNames = {
    video: 'videoai-full-cycle.mp4',
    audio: 'videoai-full-cycle.wav',
    music: 'videoai-full-cycle.mp3',
};

function ffmpegAvailable(): boolean {
    return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
}

function ffprobeAvailable(): boolean {
    return spawnSync('ffprobe', ['-version'], { stdio: 'ignore' }).status === 0;
}

function makeFixtures(): void {
    const visualsDir = resolveProjectPath('input', 'visuals');
    const voiceoverDir = resolveProjectPath('input', 'voiceover');
    const bgmDir = resolveProjectPath('input', 'bgm');
    fs.mkdirSync(visualsDir, { recursive: true });
    fs.mkdirSync(voiceoverDir, { recursive: true });
    fs.mkdirSync(bgmDir, { recursive: true });

    execFileSync('ffmpeg', [
        '-y', '-f', 'lavfi', '-i', 'color=c=0x334155:s=320x180:r=24', '-t', '3',
        '-pix_fmt', 'yuv420p', path.join(visualsDir, fixtureNames.video),
    ], { stdio: 'ignore' });
    execFileSync('ffmpeg', [
        '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '3',
        path.join(voiceoverDir, fixtureNames.audio),
    ], { stdio: 'ignore' });
    execFileSync('ffmpeg', [
        '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100', '-t', '3',
        path.join(bgmDir, fixtureNames.music),
    ], { stdio: 'ignore' });
}

function removeFixtures(): void {
    for (const [folder, filename] of [
        ['visuals', fixtureNames.video],
        ['voiceover', fixtureNames.audio],
        ['bgm', fixtureNames.music],
    ] as const) {
        fs.rmSync(resolveProjectPath('input', folder, filename), { force: true });
    }
}

function findMp4(root: string): string | undefined {
    if (!fs.existsSync(root)) return undefined;
    const pending = [root];
    while (pending.length > 0) {
        const current = pending.pop()!;
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const fullPath = path.join(current, entry.name);
            if (entry.isDirectory()) pending.push(fullPath);
            else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp4')) return fullPath;
        }
    }
    return undefined;
}

const testFullCycle = RUN_FULL && ffmpegAvailable() && ffprobeAvailable() ? test : test.skip;

testFullCycle('HTTP full cycle creates a valid MP4 from local fixtures', async () => {
    makeFixtures();
    const jobsFile = resolveWorkspacePath('cache', 'jobs.json');
    const jobsSnapshot = fs.existsSync(jobsFile) ? fs.readFileSync(jobsFile) : undefined;
    const server = await new Promise<ReturnType<typeof expressApp.listen>>((resolve) => {
        const instance = expressApp.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    let outputRoot: string | undefined;

    try {
        const createResponse = await fetch(`${baseUrl}/generate-video`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: 'HTTP Full Cycle Fixture',
                script: `A local fixture proves the complete video generation cycle works. [Visual: ${fixtureNames.video}]`,
                orientation: 'landscape',
                defaultVideo: fixtureNames.video,
                personalAudio: fixtureNames.audio,
                backgroundMusic: fixtureNames.music,
                skipReview: true,
                showText: true,
            }),
        });
        const accepted = await createResponse.json() as { success: boolean; data?: { jobId?: string; publicId?: string }; error?: string };
        assert.equal(createResponse.status, 202, accepted.error);
        assert.equal(accepted.success, true);
        assert.ok(accepted.data?.jobId);
        assert.ok(accepted.data?.publicId);

        const deadline = Date.now() + 180_000;
        let status: any;
        do {
            await new Promise((resolve) => setTimeout(resolve, 500));
            const statusResponse = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(accepted.data!.jobId!)}`);
            status = await statusResponse.json();
            assert.equal(status.success, true);
            if (status.data.status === 'failed' || status.data.status === 'cancelled') {
                assert.fail(`job ended as ${status.data.status}: ${status.data.error || status.data.message}`);
            }
        } while (status.data.status !== 'completed' && Date.now() < deadline);

        assert.equal(status.data.status, 'completed', `job did not complete: ${status.data.message}`);
        outputRoot = resolveProjectPath('output', accepted.data!.publicId!);
        const mp4Path = findMp4(outputRoot);
        assert.ok(mp4Path, `no MP4 found below ${outputRoot}`);
        const probe = JSON.parse(execFileSync('ffprobe', [
            '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', mp4Path,
        ], { encoding: 'utf8' })) as { streams?: Array<{ codec_type?: string }>; format?: { duration?: string } };
        assert.ok(probe.streams?.some((stream) => stream.codec_type === 'video'));
        assert.ok(Number(probe.format?.duration) > 0);
    } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        removeFixtures();
        if (outputRoot) fs.rmSync(outputRoot, { recursive: true, force: true });
        if (jobsSnapshot) fs.writeFileSync(jobsFile, jobsSnapshot);
        else fs.rmSync(jobsFile, { force: true });
    }
});
