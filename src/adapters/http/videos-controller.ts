import { Request, Response } from 'express';
import { mediaAppService } from '../../application/media-app.service';

export const getVideos = (req: Request, res: Response) => {
    const result = mediaAppService.listVideoLibrary(req);
    res.json({ success: true, data: result.items, meta: result.meta });
};

export const getVideoById = (req: Request, res: Response) => {
    res.json({ success: true, data: mediaAppService.getVideoLibraryDetails(String(req.params.videoId), req) });
};

export const getVideoStatus = (req: Request, res: Response) => {
    res.json({ success: true, data: mediaAppService.getVideoLibraryStatus(String(req.params.videoId)) });
};

export const streamVideo = (req: Request, res: Response) => {
    const video = mediaAppService.getPublishedVideoFile(String(req.params.videoId), req);
    res.type('video/mp4').sendFile(video.videoPath);
};

export const downloadVideo = (req: Request, res: Response) => {
    const video = mediaAppService.getPublishedVideoFile(String(req.params.videoId), req);
    res.download(video.videoPath, video.videoFilename);
};
