import { ffmpegPath } from '../lib/ffmpeg';
import { renderStoryboardVideo } from '../storyboard/render';
import type { RenderContext, Renderer } from './index';

/**
 * Storyboard (photo → video) renderer.
 *
 * Registered under the existing `ffmpeg` kind so the renderer contract and
 * every legacy call site stay untouched; it is only instantiated when a job
 * carries `mode: 'storyboard'`.
 */
export class PhotoFfmpegRenderer implements Renderer {
    readonly kind = 'ffmpeg' as const;

    canRun(): boolean {
        try {
            return Boolean(ffmpegPath());
        } catch {
            return false;
        }
    }

    async render(context: RenderContext): Promise<void> {
        if (!this.canRun()) {
            throw new Error('محرّك الصور يحتاج FFmpeg. ثبّت ffmpeg أو اضبط FFMPEG_BIN.');
        }
        await renderStoryboardVideo(context);
    }
}
