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
    planPath: string;
    sceneDataPath: string;
}

function existingDirectory(...candidates: string[]): string | undefined {
    return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isDirectory());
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

    const outputDir = existingDirectory(legacyOutputDir, jobOutputDir) || legacyOutputDir;
    const workspaceDir = existingDirectory(agenticWorkspaceDir, legacyWorkspaceDir) || agenticWorkspaceDir;
    const hasAgenticFiles = fs.existsSync(path.join(agenticWorkspaceDir, 'plan.json'));
    const hasLegacyFiles = fs.existsSync(path.join(legacyOutputDir, 'scene-data.json'));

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
        planPath: path.join(workspaceDir, 'plan.json'),
        sceneDataPath: path.join(outputDir, 'scene-data.json'),
    };
}
