/**
 * ai/intelligence/script-enhance.ts — local LLM script enhancement.
 *
 * Optimizes input scripts for engagement using a local LLM (Ollama).
 * Adds hooks, pacing cues, and emphasis markers.
 *
 * Identity-preserving: returns original script if enhancement fails.
 */

import { logInfo } from '../../../shared/logging/runtime-logging.js';
import { llmGateway } from '../../../services/llm/index.js';

export interface EnhancedScript {
    title: string;
    hook: string;
    scenes: EnhancedScene[];
    emphasisWords: string[];
}

export interface EnhancedScene {
    voiceoverText: string;
    searchKeywords: string[];
    visualHint: string;
    pacing: 'fast' | 'medium' | 'slow';
}

/** Check if script enhancement is available. */
export function isEnabled(): boolean {
    return true;
}

/** Available when the provider rotation has at least one eligible provider. */
export async function isAvailable(): Promise<boolean> {
    return llmGateway.hasEligibleProvider();
}

/**
 * Enhance a script for better engagement.
 * Returns enhanced script or null on failure.
 */
export async function enhance(opts: {
    title: string;
    script: string;
    platform?: 'youtube' | 'shorts' | 'tiktok';
}): Promise<EnhancedScript | null> {
    if (!llmGateway.hasEligibleProvider()) {
        logInfo('[SCRIPT-ENHANCE] No AI provider configured - skipping');
        return null;
    }

    try {
        const { data } = await llmGateway.completeJson<EnhancedScript>({
            task: 'script-enhance',
            maxTokens: 3000,
            messages: [
                {
                    role: 'system',
                    content:
                        'You are an expert video script writer. Return ONLY valid JSON matching the requested shape.',
                },
                { role: 'user', content: buildEnhancementPrompt(opts) },
            ],
        });
        return data;
    } catch (e: any) {
        logInfo(`[SCRIPT-ENHANCE] Failed: ${e?.message ?? e}`);
        return null;
    }
}

function buildEnhancementPrompt(opts: any): string {
    const platform = opts.platform || 'youtube';
    return `You are an expert ${platform} script writer. Rewrite the following script for maximum engagement.

Return a JSON object with:
- title: catchy title (under 60 chars)
- hook: opening line (first 5 seconds, must grab attention)
- scenes: array of objects with:
  - voiceoverText: narration for this scene
  - searchKeywords: 3-5 visual search keywords
  - visualHint: brief description of what should be shown
  - pacing: "fast" | "medium" | "slow"
- emphasisWords: words that should be visually emphasized (pop-on-beat)

Script to enhance:
${opts.script}

Return ONLY valid JSON. No explanation.`;
}
