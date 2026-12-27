import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegPath } from '../lib/ffmpeg.js';
import { projectPaths } from './paths.js';
import {
    addImage,
    createProject,
    deleteProject,
    getBundle,
    getProject,
    listProjects,
    removeItem,
    updateProject,
} from './service.js';

const created: string[] = [];

after(() => {
    for (const projectId of created) {
        try {
            deleteProject(projectId);
        } catch {
            /* already gone */
        }
    }
});

function newProject(title = 'service-test'): string {
    const project = createProject({ title });
    created.push(project.id);
    return project.id;
}

function ffmpegAvailable(): boolean {
    try {
        return Boolean(ffmpegPath());
    } catch {
        return false;
    }
}

function samplePhoto(size = '800x600'): Buffer {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-photo-'));
    const file = path.join(dir, 'p.png');
    execFileSync(ffmpegPath(), ['-y', '-f', 'lavfi', '-i', `color=c=0x445566:s=${size}`, '-frames:v', '1', file], {
        stdio: 'ignore',
    });
    return fs.readFileSync(file);
}

describe('storyboard projects', () => {
    test('createProject writes defaults and creates the project directory', () => {
        const id = newProject('مشروعي');
        const project = getProject(id);
        assert.equal(project.title, 'مشروعي');
        assert.equal(project.settings.aspect, '9:16');
        assert.equal(project.settings.fps, 25);
        assert.equal(project.items.length, 0);
        assert.ok(fs.existsSync(projectPaths(id).dir));
        assert.ok(listProjects().some((entry) => entry.id === id));
    });

    test('updateProject rejects items pointing at unknown photos', () => {
        const id = newProject();
        assert.throws(
            () =>
                updateProject(id, {
                    items: [
                        {
                            id: 'it_unknown1',
                            assetId: 'as_missing',
                            durationSec: 3,
                            motion: 'auto',
                            grade: 'none',
                            audio: { mode: 'none' },
                        },
                    ],
                }),
            /غير موجودة/,
        );
    });

    test('updateProject rejects duplicate item ids', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const id = newProject();
        const { item } = await addImage(id, samplePhoto(), 'a.png');
        assert.ok(item);
        assert.throws(() => updateProject(id, { items: [item, item] }), /مكرر/);
    });

    test('updateProject rejects invalid settings', () => {
        const id = newProject();
        assert.throws(() => updateProject(id, { settings: { aspect: '4:3' } as never }));
    });

    test('getBundle reports an estimate only when photos exist', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const id = newProject();
        assert.equal(getBundle(id).estimate, null);
        await addImage(id, samplePhoto(), 'a.png');
        const bundle = getBundle(id);
        assert.equal(bundle.project.items.length, 1);
        assert.ok(bundle.estimate);
        assert.equal(bundle.estimate?.images, 1);
    });

    test('duplicate uploads are not duplicated in the storyboard', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const id = newProject();
        const buffer = samplePhoto();
        await addImage(id, buffer, 'a.png');
        const again = await addImage(id, buffer, 'a.png');
        assert.equal(again.item, null);
        assert.equal(getProject(id).items.length, 1);
    });

    test('removeItem drops a scene but keeps the asset for reuse', async (t) => {
        if (!ffmpegAvailable()) {
            t.skip('ffmpeg is not installed in this environment');
            return;
        }
        const id = newProject();
        const { item } = await addImage(id, samplePhoto(), 'a.png');
        assert.ok(item);
        const project = removeItem(id, item.id);
        assert.equal(project.items.length, 0);
        assert.equal(fs.readdirSync(projectPaths(id).assetsDir).filter((name) => name.endsWith('.jpg')).length, 1);
    });

    test('deleteProject removes the whole directory', () => {
        const id = newProject();
        assert.ok(fs.existsSync(projectPaths(id).dir));
        deleteProject(id);
        assert.equal(fs.existsSync(projectPaths(id).dir), false);
        created.splice(created.indexOf(id), 1);
    });
});
