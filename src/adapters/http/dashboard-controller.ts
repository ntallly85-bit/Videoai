import { Request, Response } from 'express';
import os from 'os';
import { jobStore } from '../../infrastructure/persistence/job-store';
import { runHealthCheck } from '../../services/health.service';
import { mediaAppService } from '../../application/media-app.service';
import { catalogAppService } from '../../application/catalog-app.service';

export const getOverview = (req: Request, res: Response) => {
    const jobs = jobStore.all();
    const health = runHealthCheck();
    const publishedVideos = mediaAppService.listPublishedVideos(req);
    const byStatus = jobs.reduce<Record<string, number>>((counts, job) => {
        counts[job.status] = (counts[job.status] || 0) + 1;
        return counts;
    }, {});

    res.json({
        success: true,
        data: {
            jobs: { total: jobs.length, byStatus },
            videos: { published: publishedVideos.length },
            catalogs: {
                projects: catalogAppService.projects.all().length,
                templates: catalogAppService.templates.all().length,
                characters: catalogAppService.characters.all().length,
                channels: catalogAppService.channels.all().length,
            },
            device: { overall: health.overall, platform: process.platform, arch: process.arch },
            updatedAt: new Date().toISOString(),
        },
    });
};

export const getDevice = (_req: Request, res: Response) => {
    const health = runHealthCheck();
    const memory = process.memoryUsage();
    res.json({
        success: true,
        data: {
            status: health.overall,
            platform: process.platform,
            arch: process.arch,
            nodeVersion: process.version,
            uptimeSec: Math.round(process.uptime()),
            memory: {
                processHeapUsedMB: Math.round(memory.heapUsed / 1024 / 1024),
                processRssMB: Math.round(memory.rss / 1024 / 1024),
                systemTotalMB: Math.round(os.totalmem() / 1024 / 1024),
                systemFreeMB: Math.round(os.freemem() / 1024 / 1024),
            },
            checks: health.checks,
            environment: health.environment,
        },
    });
};
