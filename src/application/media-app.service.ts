import { Request } from 'express';
import {
    getJobData,
    getVideo,
    listMusicFiles,
    listVoiceFiles,
    listVideos,
    publicVideo,
} from '../services/video.service';
import { JobStatus } from '../shared/contracts/job.contract';
import { NotFoundError } from '../lib/errors';
import { videoLibraryStore } from '../infrastructure/persistence/video-library-store';

export class MediaAppService {
    listPublishedVideos(req: Request) {
        return listVideos(req).map(publicVideo);
    }

    listVideoLibrary(req: Request) {
        const entries = videoLibraryStore.all();
        const byId = new Map<string, Record<string, unknown>>();
        for (const entry of entries) {
            const canPlay = entry.status === 'completed' && entry.fileAvailable && Boolean(entry.id);
            byId.set(entry.id, {
                id: entry.id,
                jobId: entry.jobId,
                title: entry.title,
                createdAt: entry.createdAt,
                status: entry.status,
                phase: entry.phase,
                stage: entry.stage,
                progress: entry.progress,
                orientation: entry.orientation,
                durationSeconds: entry.durationSeconds,
                resolution: entry.resolution,
                sceneCount: entry.sceneCount,
                audioStatus: entry.audioStatus,
                error: entry.error,
                fileAvailable: entry.fileAvailable,
                watchUrl: canPlay ? `/videos/${encodeURIComponent(entry.id)}` : `/jobs/${encodeURIComponent(entry.jobId)}`,
                downloadUrl: canPlay ? `/download/${encodeURIComponent(entry.id)}` : null,
                detailsUrl: `/jobs/${encodeURIComponent(entry.jobId)}`,
                thumbnailUrl: entry.thumbnailPath ? `/files/${encodeURIComponent(entry.id)}/thumbnail` : null,
                videoUrl: canPlay ? `/files/${encodeURIComponent(entry.id)}/video` : null,
            });
        }
        for (const video of listVideos(req)) {
            if (!byId.has(video.id)) {
                byId.set(video.id, {
                    ...publicVideo(video),
                    jobId: null,
                    status: 'completed',
                    phase: 'completed',
                    stage: 'completed',
                    progress: 100,
                    fileAvailable: true,
                    detailsUrl: video.watchUrl,
                });
            }
        }
        const query = typeof req.query.q === 'string' ? req.query.q.trim().toLocaleLowerCase() : '';
        const requestedStatus = typeof req.query.status === 'string' ? req.query.status : '';
        const sortOldest = req.query.sort === 'oldest';
        let filtered = Array.from(byId.values()).filter((item) => {
            const matchesQuery = !query || String(item.title || '').toLocaleLowerCase().includes(query);
            const matchesStatus = !requestedStatus || item.status === requestedStatus;
            return matchesQuery && matchesStatus;
        });
        filtered.sort((left, right) => {
            const delta = String(left.createdAt || '').localeCompare(String(right.createdAt || ''));
            return sortOldest ? delta : -delta;
        });
        const total = filtered.length;
        const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
        const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(req.query.pageSize || '100'), 10) || 100));
        const hasPaging = req.query.page !== undefined || req.query.pageSize !== undefined;
        if (hasPaging) filtered = filtered.slice((page - 1) * pageSize, page * pageSize);
        return {
            items: filtered,
            meta: { page, pageSize: hasPaging ? pageSize : total, total, totalPages: hasPaging ? Math.max(1, Math.ceil(total / pageSize)) : 1 },
        };
    }

    listPublishedVideoRecords(req: Request) {
        return listVideos(req);
    }

    getPublishedVideo(videoId: string, req: Request) {
        const video = getVideo(videoId, req);
        if (!video) {
            throw new NotFoundError('Video not found.');
        }

        return publicVideo(video);
    }

    getVideoLibraryDetails(videoId: string, req: Request) {
        const entry = videoLibraryStore.all().find((item) => item.id === videoId || item.jobId === videoId);
        if (!entry) return this.getPublishedVideo(videoId, req);
        const listed = this.listVideoLibrary(req).items.find((item) => item.jobId === entry.jobId);
        return { ...listed, description: entry.description, script: entry.script };
    }

    getVideoLibraryStatus(videoId: string) {
        const entry = videoLibraryStore.all().find((item) => item.id === videoId || item.jobId === videoId);
        if (!entry) throw new NotFoundError('Video record not found.');
        return {
            id: entry.id,
            jobId: entry.jobId,
            status: entry.status,
            phase: entry.phase,
            stage: entry.stage,
            progress: entry.progress,
            audioStatus: entry.audioStatus,
            fileAvailable: entry.fileAvailable,
            error: entry.error,
            createdAt: entry.createdAt,
            updatedAt: entry.updatedAt,
        };
    }

    getPublishedVideoFile(videoId: string, req: Request) {
        const video = getVideo(videoId, req);
        if (!video) {
            throw new NotFoundError('Video not found.');
        }

        return video;
    }

    buildJobResponse(job: JobStatus, req: Request) {
        return getJobData(job, req);
    }

    buildJobLinks(jobId: string, req: Request) {
        return {
            statusUrl: `/api/jobs/${encodeURIComponent(jobId)}`,
            statusPageUrl: `/jobs/${encodeURIComponent(jobId)}`,
        };
    }

    listMusicFiles() {
        return listMusicFiles();
    }

    listVoiceFiles() {
        return listVoiceFiles();
    }
}

export const mediaAppService = new MediaAppService();
