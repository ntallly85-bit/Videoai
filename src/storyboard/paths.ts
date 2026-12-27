import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BadRequestError, NotFoundError } from '../lib/errors';
import { resolveWorkspacePath } from '../shared/runtime/paths';
import type { StoryboardAssetIndex, StoryboardProject } from './types';

/** Everything a storyboard owns lives below workspace/storyboard/<projectId>. */
export function storyboardRoot(): string {
    return resolveWorkspacePath('storyboard');
}

const SAFE_ID = /^[a-z0-9_]{3,64}$/;

export function assertSafeId(value: string, label = 'id'): string {
    if (!SAFE_ID.test(value)) {
        throw new BadRequestError(`Invalid ${label}.`);
    }
    return value;
}

export interface StoryboardPaths {
    dir: string;
    projectFile: string;
    assetIndexFile: string;
    assetsDir: string;
    thumbsDir: string;
    audioDir: string;
    renderDir: string;
    previewDir: string;
}

export function projectPaths(projectId: string): StoryboardPaths {
    const id = assertSafeId(projectId, 'storyboard project id');
    const dir = storyboardRoot() + path.sep + id;
    const assetsDir = path.join(dir, 'assets');
    return {
        dir,
        projectFile: path.join(dir, 'project.json'),
        assetIndexFile: path.join(dir, 'assets.json'),
        assetsDir,
        thumbsDir: path.join(assetsDir, 'thumbs'),
        audioDir: path.join(dir, 'audio'),
        renderDir: path.join(dir, 'render'),
        previewDir: path.join(dir, 'preview'),
    };
}

export function ensureProjectDirs(paths: StoryboardPaths): void {
    for (const dir of [paths.dir, paths.assetsDir, paths.thumbsDir, paths.audioDir, paths.renderDir, paths.previewDir]) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

export function newProjectId(): string {
    return `sb_${randomBytes(8).toString('hex')}`;
}

export function newItemId(): string {
    return `it_${randomBytes(6).toString('hex')}`;
}

export function newAssetId(): string {
    return `as_${randomBytes(8).toString('hex')}`;
}

export function readJsonFile<T>(file: string): T | null {
    try {
        if (!fs.existsSync(file)) return null;
        return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch {
        return null;
    }
}

/** Write JSON atomically so a crash never leaves a half-written project. */
export function writeJsonFile(file: string, data: unknown): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2), { flag: 'wx' });
    try {
        fs.renameSync(temporary, file);
    } catch (error) {
        try {
            fs.unlinkSync(temporary);
        } catch {
            /* keep the original error */
        }
        throw error;
    }
}

export function readProject(projectId: string): StoryboardProject {
    const paths = projectPaths(projectId);
    const project = readJsonFile<StoryboardProject>(paths.projectFile);
    if (!project || project.id !== paths.dir.split(path.sep).pop()) {
        throw new NotFoundError('Storyboard project not found.');
    }
    return project;
}

export function writeProject(project: StoryboardProject): void {
    const paths = projectPaths(project.id);
    ensureProjectDirs(paths);
    writeJsonFile(paths.projectFile, project);
}

export function readAssetIndex(projectId: string): StoryboardAssetIndex {
    const paths = projectPaths(projectId);
    return readJsonFile<StoryboardAssetIndex>(paths.assetIndexFile) ?? { version: 1, assets: [] };
}

export function writeAssetIndex(projectId: string, index: StoryboardAssetIndex): void {
    const paths = projectPaths(projectId);
    writeJsonFile(paths.assetIndexFile, index);
}

export function listProjectSummaries(): Array<{ id: string; title: string; updatedAt: string; items: number; aspect: string }> {
    const root = storyboardRoot();
    if (!fs.existsSync(root)) return [];
    return fs
        .readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^sb_[a-z0-9]{8,40}$/.test(entry.name))
        .flatMap((entry) => {
            const project = readJsonFile<StoryboardProject>(path.join(root, entry.name, 'project.json'));
            if (!project) return [];
            return [
                {
                    id: project.id,
                    title: project.title,
                    updatedAt: project.updatedAt,
                    items: project.items.length,
                    aspect: project.settings.aspect,
                },
            ];
        })
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function projectDiskUsageBytes(projectId: string): number {
    const paths = projectPaths(projectId);
    if (!fs.existsSync(paths.dir)) return 0;
    let total = 0;
    const walk = (dir: string): void => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.isFile()) {
                try {
                    total += fs.statSync(full).size;
                } catch {
                    /* file vanished mid-walk */
                }
            }
        }
    };
    walk(paths.dir);
    return total;
}

/** Remove a project and every file it owns. Callers must confirm ownership first. */
export function deleteProjectDir(projectId: string): void {
    const paths = projectPaths(projectId);
    if (!fs.existsSync(paths.dir)) {
        throw new NotFoundError('Storyboard project not found.');
    }
    fs.rmSync(paths.dir, { recursive: true, force: true });
}
