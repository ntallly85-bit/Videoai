import { renderVideo } from '../render.js';
import { isTermuxRuntime } from './index.js';
import type { RenderContext, Renderer } from './index.js';

export class RemotionRenderer implements Renderer {
    readonly kind = 'remotion' as const;

    canRun(): boolean {
        return !isTermuxRuntime();
    }

    async render(context: RenderContext): Promise<void> {
        await renderVideo(context.outputDir, {
            shouldCancel: context.shouldCancel,
            exportCaptions: context.exportCaptions,
            captionCueMode: context.captionCueMode,
        });
    }
}
