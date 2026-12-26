import * as fs from 'fs';
import * as path from 'path';
import { jobStore } from './job-store';
import { resolveProjectPath } from '../../shared/runtime/paths';

export type JobStorageKind = 'legacy' | 'agentic' | 'hybrid' | 'unknown';

export interface ResolvedJobStorage {
    jobId: string;
    publicId: string;
    kind: JobStorageKind;
    outputDir: string;
    workspaceDir: string;
    renderDir: string;
    metadataFile: string;
    planPath: string;
    sceneDataPath: string;
    sceneDataCandidates: string[];
    directorPath: string;
}

function existingDirectory(...candidates: string[]): string | undefined {
    return candidates.find((candidate) => {
        try { return fs.existsSync(candidate) && fs.statSync(candidate).isDirectory(); } catch { return false; }
    });
}

/**
 * Resolves a job reference without assuming that jobId equals publicId.
 * Legacy jobs are stored below output/<publicId>; agentic jobs below
 * workspace/jobs/<jobId>. Existing layouts are read in place and are never moved.
 */
export function resolveJobStorage(jobId: string): ResolvedJobStorage {
    const job = jobStore.get(jobId);
    const publicId = job?.publicId || jobId;
    const legacyOutputDir = resolveProjectPath('output', publicId);
    const jobOutputDir = resolveProjectPath('output', jobId);
    const agenticWorkspaceDir = resolveProjectPath('workspace', 'jobs', jobId);
    const legacyWorkspaceDir = resolveProjectPath('workspace', publicId);
    const outputCandidates = [...new Set([legacyOutputDir, jobOutputDir])];
    const sceneDataDirs = [...new Set([...outputCandidates, agenticWorkspaceDir, legacyWorkspaceDir])];
    const outputDir = sceneDataDirs.find((candidate) => fs.existsSync(path.join(candidate, 'scene-data.json')))
        || existingDirectory(...outputCandidates)
        || legacyOutputDir;
    const workspaceDir = existingDirectory(agenticWorkspaceDir, legacyWorkspaceDir) || agenticWorkspaceDir;
    const hasAgenticFiles = fs.existsSync(path.join(agenticWorkspaceDir, 'plan.json')) || fs.existsSync(path.join(agenticWorkspaceDir, 'job.json'));
    const hasLegacyFiles = outputCandidates.some((candidate) => fs.existsSync(path.join(candidate, 'scene-data.json')));

    let kind: JobStorageKind = 'unknown';
    if (hasAgenticFiles && hasLegacyFiles) kind = 'hybrid';
    else if (hasAgenticFiles) kind = 'agentic';
    else if (hasLegacyFiles || job?.publicId) kind = 'legacy';

    return {
        jobId,
        publicId,
        kind,
        outputDir,
        workspaceDir,
        renderDir: hasAgenticFiles ? path.join(workspaceDir, 'render') : outputDir,
        metadataFile: hasAgenticFiles ? path.join(workspaceDir, 'job.json') : path.join(outputDir, 'scene-data.json'),
        planPath: path.join(workspaceDir, 'plan.json'),
        sceneDataPath: path.join(outputDir, 'scene-data.json'),
        sceneDataCandidates: sceneDataDirs.map((candidate) => path.join(candidate, 'scene-data.json')),
        directorPath: path.join(workspaceDir, 'director.json'),
    };
}
