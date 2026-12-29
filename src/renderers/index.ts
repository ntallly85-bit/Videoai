import type { JobRequestOptions } from '../shared/contracts/job.contract';

export type RendererKind = 'remotion' | 'ffmpeg';

export interface RenderContext {
    outputDir: string;
    options?: JobRequestOptions;
    shouldCancel?: () => boolean;
    exportCaptions?: boolean;
    captionCueMode?: 'sentence' | 'word';
    /** Optional coarse progress for long renders (storyboard segments). */
    onProgress?: (percent: number, message: string) => void;
}

export interface Renderer {
    readonly kind: RendererKind;
    canRun(): boolean | Promise<boolean>;
    render(context: RenderContext): Promise<string | void>;
}

export function isTermuxRuntime(): boolean {
    return process.platform === 'android' || String(process.env.PREFIX || '').includes('com.termux');
}

export function resolveRendererKind(options?: { mode?: 'ai' | 'storyboard' }): RendererKind {
    // Storyboard jobs are always FFmpeg: the photo composer needs deterministic,
    // frame-accurate cuts and must also run on Termux (no Chromium there).
    if (options?.mode === 'storyboard') return 'ffmpeg';
    const requested = String(process.env.VIDEO_RENDERER || '').trim().toLowerCase();
    if (requested === 'ffmpeg') return 'ffmpeg';
    if (requested === 'remotion') return 'remotion';
    return isTermuxRuntime() ? 'ffmpeg' : 'remotion';
}

/**
 * Compatibility entry point for the legacy dashboard pipeline.
 * The old scene-data contract stays unchanged while the renderer is selected
 * once, before loading Remotion (important for Termux where rspack is absent).
 */
export async function renderJobVideo(context: RenderContext): Promise<string | void> {
    if (context.options?.mode === 'storyboard') {
        const { PhotoFfmpegRenderer } = await import('./photo-renderer.js');
        const photoRenderer = new PhotoFfmpegRenderer();
        if (!photoRenderer.canRun()) throw new Error('Photo renderer needs FFmpeg. Install ffmpeg or set FFMPEG_BIN.');
        return photoRenderer.render(context);
    }

    if (resolveRendererKind(context.options) === 'ffmpeg') {
        const { FfmpegRenderer } = await import('./ffmpeg-renderer.js');
        const renderer = new FfmpegRenderer();
        if (!await renderer.canRun()) throw new Error('FFmpeg renderer is unavailable. Install ffmpeg or set FFMPEG_BIN.');
        return renderer.render(context);
    }

    const { RemotionRenderer } = await import('./remotion-renderer.js');
    const renderer = new RemotionRenderer();
    if (!await renderer.canRun()) throw new Error('Remotion renderer is unavailable on this platform.');
    return renderer.render(context);
}
