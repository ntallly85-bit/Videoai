import type { JobRequestOptions } from '../shared/contracts/job.contract';

export type RendererKind = 'remotion' | 'ffmpeg';

export interface RenderContext {
    outputDir: string;
    options?: JobRequestOptions;
    shouldCancel?: () => boolean;
    exportCaptions?: boolean;
    captionCueMode?: 'sentence' | 'word';
}

export interface Renderer {
    readonly kind: RendererKind;
    canRun(): boolean | Promise<boolean>;
    render(context: RenderContext): Promise<string | void>;
}

export function isTermuxRuntime(): boolean {
    return process.platform === 'android' || String(process.env.PREFIX || '').includes('com.termux');
}

export function resolveRendererKind(): RendererKind {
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
    if (resolveRendererKind() === 'ffmpeg') {
        const { FfmpegRenderer } = await import('./ffmpeg-renderer.js');
        return new FfmpegRenderer().render(context);
    }

    const { RemotionRenderer } = await import('./remotion-renderer.js');
    return new RemotionRenderer().render(context);
}
