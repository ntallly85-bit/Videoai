import { BadRequestError, ServiceUnavailableError } from '../lib/errors';
import { appLogger } from '../lib/logger';
import { ensureOllamaReady } from '../lib/ollama-bootstrap';
import { llmGateway } from './llm/index.js';
import { aiProviderService } from './ai-provider.service.js';

export interface ScriptGenerationResult {
    title: string;
    script: string;
}

const aiLogger = appLogger.child({ component: 'ai-service' });
let ollamaBootstrapAttempted = false;

/**
 * Every text-generation path funnels through LlmGateway so provider rotation,
 * failover and usage logging stay in one place. When nothing is configured we
 * make one best-effort attempt to register a local Ollama provider, then fall
 * back to heuristics at the caller level.
 */
async function ensureProviderAvailable(): Promise<void> {
    if (llmGateway.hasEligibleProvider() || ollamaBootstrapAttempted) return;
    ollamaBootstrapAttempted = true;
    try {
        await ensureOllamaReady({ model: process.env.OLLAMA_SCRIPT_MODEL || process.env.OLLAMA_MODEL });
        await aiProviderService.discoverOllama();
    } catch (error) {
        aiLogger.warn('ai.ollama_bootstrap_failed', {}, error);
    }
}

function parseJsonPayload<T>(content: string, malformedMessage: string): T {
    try {
        return JSON.parse(content) as T;
    } catch {
        const jsonMatch = content.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
        if (jsonMatch) {
            try {
                return JSON.parse(jsonMatch[0]) as T;
            } catch {
                aiLogger.warn('ai.response.parse_failed', { preview: content.slice(0, 200) });
            }
        }
        throw new BadRequestError(malformedMessage);
    }
}

async function generateJson<T>(systemInstruction: string, prompt: string, task: string, maxTokens = 1600): Promise<T> {
    await ensureProviderAvailable();
    const { data } = await llmGateway.completeJson<T>({
        task,
        maxTokens,
        messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: prompt },
        ],
    });
    return data;
}

export async function generateScriptFromPrompt(prompt: string): Promise<ScriptGenerationResult> {
    const systemInstruction = `You are an expert video script director. Turn the user's prompt into an engaging video script.
Rules:
1. Divide the video into scenes. Put a [Visual: ...] tag (3-6 words) before each scene.
2. Write only the spoken narration after each tag.
3. Never add speaker labels like (Narrator) or Voiceover:.
4. Respond with ONLY valid JSON: {"title": "A short video title", "script": "full script with [Visual: ...] tags"}.`;

    try {
        const parsed = await generateJson<{ title?: string; script?: string }>(
            systemInstruction,
            `Write a video script about: ${prompt}`,
            'script',
        );
        return {
            title: parsed.title || 'Untitled AI Script',
            script: parsed.script || prompt,
        };
    } catch (error) {
        aiLogger.warn('ai.script_generation_failed', {}, error);
        return {
            title: prompt.slice(0, 60) || 'Untitled',
            script: `[Visual: ${prompt.slice(0, 80)}]\n${prompt}`,
        };
    }
}

function normalizeHashtags(value: unknown): string {
    if (Array.isArray(value)) {
        return value
            .map((tag) => String(tag).trim())
            .filter(Boolean)
            .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
            .join(' ');
    }
    return String(value ?? '').trim();
}

export async function generateMetadataAI(
    title: string,
    scenes: { voiceoverText: string; searchKeywords: string[] }[],
): Promise<{ description: string; hashtags: string }> {
    const sceneText = scenes.map((scene) => scene.voiceoverText).join('\n');
    const allKeywords = [...new Set(scenes.flatMap((scene) => scene.searchKeywords))];
    const systemInstruction = `You are a social media content creator. Generate a compelling description and relevant hashtags.
Return ONLY valid JSON: {"description": "2-3 sentences", "hashtags": ["#tag1", "#tag2"]}.`;

    try {
        const parsed = await generateJson<{ description?: string; hashtags?: unknown }>(
            systemInstruction,
            `Video title: "${title}"\nScene voiceovers:\n${sceneText}\n\nSearch keywords: ${allKeywords.join(', ')}`,
            'metadata',
            900,
        );
        return {
            description: String(parsed.description ?? '').trim(),
            hashtags: normalizeHashtags(parsed.hashtags),
        };
    } catch (error) {
        throw new ServiceUnavailableError('Failed to generate metadata with the configured AI provider.', {
            provider: 'llm-gateway',
            reason: error instanceof Error ? error.message : String(error),
        });
    }
}

export async function refineSceneAI(
    text: string,
    keywords: string[],
    instruction: string,
): Promise<{ voiceoverText: string; searchKeywords: string[] }> {
    const systemInstruction = `You are a video script editor. Refine one scene following the user's instruction.
Return ONLY valid JSON: {"voiceoverText": "updated narration", "searchKeywords": ["short", "visual", "keywords"]}.`;

    try {
        const content = await generateJson<{ voiceoverText?: string; searchKeywords?: unknown }>(
            systemInstruction,
            `Current scene text: "${text}"\nCurrent keywords: ${JSON.stringify(keywords)}\nUser instruction: "${instruction}"`,
            'scene-refine',
            700,
        );
        return {
            voiceoverText: content.voiceoverText?.trim() || text,
            searchKeywords: Array.isArray(content.searchKeywords)
                ? content.searchKeywords.map(String).filter(Boolean).slice(0, 12)
                : keywords,
        };
    } catch (error) {
        aiLogger.warn('ai.scene_refine_failed', {}, error);
        return { voiceoverText: text, searchKeywords: keywords };
    }
}

export { parseJsonPayload };
