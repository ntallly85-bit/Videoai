/**
 * provider-catalog.ts — data-driven provider presets.
 *
 * The provider list is DATA, not code. Adding a provider means adding one entry
 * here (or a JSON override via PROVIDER_CATALOG_EXTRA_JSON); no switch statement,
 * no zod enum, no UI edit. The stored `kind` on a provider record is simply the
 * preset id (or any custom slug for `openai-compatible`).
 *
 * Protocols that need a bespoke wire format are declared explicitly. Everything
 * else speaks the OpenAI schema, which covers the large majority of vendors.
 */

export type ProviderProtocol =
    | 'openai'
    | 'anthropic'
    | 'gemini'
    | 'ollama'
    | 'cohere'
    | 'azure-openai'
    | 'cloudflare'
    | 'custom';

export type ProviderCapability =
    | 'text'
    | 'vision'
    | 'embeddings'
    | 'image-generation'
    | 'image-reference'
    | 'video-generation'
    | 'tts'
    | 'transcription'
    | 'music';

export type ProviderAuthStyle = 'bearer' | 'x-api-key' | 'query' | 'none' | 'cf-token' | 'azure-api-key';

export type ProviderGroup = 'text' | 'image' | 'video' | 'audio' | 'local';

export interface ProviderPreset {
    id: string;
    label: string;
    protocol: ProviderProtocol;
    defaultBaseUrl: string;
    defaultModel?: string;
    authStyle: ProviderAuthStyle;
    capabilities: ProviderCapability[];
    requiresApiKey: boolean;
    group: ProviderGroup;
    /** Base URL contains `{placeholder}` segments the user must fill in. */
    needsBaseUrlOverride?: boolean;
    docsUrl?: string;
}

type PresetOverrides = Partial<Omit<ProviderPreset, 'id' | 'label' | 'defaultBaseUrl'>>;

function openai(id: string, label: string, defaultBaseUrl: string, overrides: PresetOverrides = {}): ProviderPreset {
    return {
        id,
        label,
        protocol: 'openai',
        defaultBaseUrl,
        authStyle: 'bearer',
        capabilities: ['text'],
        requiresApiKey: true,
        group: 'text',
        ...overrides,
    };
}

function local(id: string, label: string, defaultBaseUrl: string, overrides: PresetOverrides = {}): ProviderPreset {
    return openai(id, label, defaultBaseUrl, { requiresApiKey: false, group: 'local', ...overrides });
}

function image(id: string, label: string, defaultBaseUrl: string, overrides: PresetOverrides = {}): ProviderPreset {
    return openai(id, label, defaultBaseUrl, {
        capabilities: ['image-generation', 'image-reference'],
        group: 'image',
        ...overrides,
    });
}

function video(id: string, label: string, defaultBaseUrl: string, overrides: PresetOverrides = {}): ProviderPreset {
    return openai(id, label, defaultBaseUrl, { capabilities: ['video-generation'], group: 'video', ...overrides });
}

function audio(id: string, label: string, defaultBaseUrl: string, overrides: PresetOverrides = {}): ProviderPreset {
    return openai(id, label, defaultBaseUrl, {
        capabilities: ['tts', 'transcription'],
        group: 'audio',
        ...overrides,
    });
}

/** Built-in presets. Ordering drives the UI grouping. */
export const PROVIDER_PRESETS: ProviderPreset[] = [
    // ── First-party / multi-capability ────────────────────────────────────
    openai('openai', 'OpenAI', 'https://api.openai.com/v1', {
        defaultModel: 'gpt-4o-mini',
        capabilities: ['text', 'vision', 'embeddings', 'image-generation', 'image-reference', 'tts', 'transcription'],
        docsUrl: 'https://platform.openai.com/docs',
    }),
    {
        id: 'anthropic',
        label: 'Anthropic Claude',
        protocol: 'anthropic',
        defaultBaseUrl: 'https://api.anthropic.com/v1',
        defaultModel: 'claude-3-5-sonnet-latest',
        authStyle: 'x-api-key',
        capabilities: ['text', 'vision'],
        requiresApiKey: true,
        group: 'text',
        docsUrl: 'https://docs.anthropic.com',
    },
    {
        id: 'gemini',
        label: 'Google Gemini',
        protocol: 'gemini',
        defaultBaseUrl: 'https://generativelanguage.googleapis.com',
        defaultModel: 'gemini-1.5-flash',
        authStyle: 'query',
        capabilities: ['text', 'vision', 'embeddings', 'image-generation', 'image-reference'],
        requiresApiKey: true,
        group: 'text',
        docsUrl: 'https://ai.google.dev',
    },
    {
        id: 'ollama',
        label: 'Ollama (محلي)',
        protocol: 'ollama',
        defaultBaseUrl: 'http://127.0.0.1:11434',
        defaultModel: 'qwen2.5:0.5b',
        authStyle: 'none',
        capabilities: ['text', 'vision', 'embeddings', 'image-generation'],
        requiresApiKey: false,
        group: 'local',
        docsUrl: 'https://ollama.com',
    },
    {
        id: 'cohere',
        label: 'Cohere',
        protocol: 'cohere',
        defaultBaseUrl: 'https://api.cohere.ai',
        defaultModel: 'command-r',
        authStyle: 'bearer',
        capabilities: ['text', 'embeddings'],
        requiresApiKey: true,
        group: 'text',
    },
    {
        id: 'azure-openai',
        label: 'Azure OpenAI',
        protocol: 'azure-openai',
        defaultBaseUrl: 'https://{resource}.openai.azure.com/openai/deployments/{deployment}',
        defaultModel: 'gpt-4o-mini',
        authStyle: 'azure-api-key',
        capabilities: ['text', 'vision', 'embeddings', 'image-generation'],
        requiresApiKey: true,
        group: 'text',
        needsBaseUrlOverride: true,
    },
    {
        id: 'cloudflare',
        label: 'Cloudflare Workers AI',
        protocol: 'cloudflare',
        defaultBaseUrl: 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run',
        defaultModel: '@cf/meta/llama-3.1-8b-instruct',
        authStyle: 'cf-token',
        capabilities: ['text', 'image-generation'],
        requiresApiKey: true,
        group: 'text',
        needsBaseUrlOverride: true,
    },
    openai('openai-compatible', 'OpenAI-compatible (مخصص)', 'https://api.example.com/v1', {
        defaultModel: 'default',
        docsUrl: 'https://platform.openai.com/docs/api-reference',
    }),

    // ── Aggregators / routers ─────────────────────────────────────────────
    openai('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', { defaultModel: 'openai/gpt-4o-mini' }),
    openai('groq', 'Groq', 'https://api.groq.com/openai/v1', { defaultModel: 'llama-3.3-70b-versatile' }),
    openai('together', 'Together AI', 'https://api.together.xyz/v1', { defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' }),
    openai('fireworks', 'Fireworks AI', 'https://api.fireworks.ai/inference/v1', { defaultModel: 'accounts/fireworks/models/llama-v3p1-70b-instruct' }),
    openai('deepinfra', 'DeepInfra', 'https://api.deepinfra.com/v1/openai', { defaultModel: 'meta-llama/Meta-Llama-3.1-70B-Instruct' }),
    openai('perplexity', 'Perplexity', 'https://api.perplexity.ai', { defaultModel: 'sonar' }),
    openai('xai', 'xAI Grok', 'https://api.x.ai/v1', { defaultModel: 'grok-2-latest' }),
    openai('mistral', 'Mistral AI', 'https://api.mistral.ai/v1', { defaultModel: 'mistral-large-latest' }),
    openai('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', { defaultModel: 'deepseek-chat' }),
    openai('sambanova', 'SambaNova', 'https://api.sambanova.ai/v1', { defaultModel: 'Meta-Llama-3.3-70B-Instruct' }),
    openai('cerebras', 'Cerebras', 'https://api.cerebras.ai/v1', { defaultModel: 'llama3.3-70b' }),
    openai('hyperbolic', 'Hyperbolic', 'https://api.hyperbolic.xyz/v1', { defaultModel: 'meta-llama/Meta-Llama-3.1-70B-Instruct' }),
    openai('nebius', 'Nebius AI Studio', 'https://api.studio.nebius.com/v1', { defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' }),
    openai('novita', 'Novita AI', 'https://api.novita.ai/v3/openai', { defaultModel: 'meta-llama/llama-3.3-70b-instruct' }),
    openai('chutes', 'Chutes', 'https://llm.chutes.ai/v1', { defaultModel: 'deepseek-ai/DeepSeek-V3' }),
    openai('kluster', 'Kluster AI', 'https://api.kluster.ai/v1', { defaultModel: 'deepseek-ai/DeepSeek-V3' }),
    openai('featherless', 'Featherless AI', 'https://api.featherless.ai/v1', { defaultModel: 'meta-llama/Meta-Llama-3.1-8B-Instruct' }),
    openai('parasail', 'Parasail', 'https://api.parasail.io/v1', { defaultModel: 'parasail-llama-3-70b' }),
    openai('gmi', 'GMI Cloud', 'https://api.gmi-serving.com/v1', { defaultModel: 'deepseek-ai/DeepSeek-R1' }),
    openai('atlas', 'Atlas Cloud', 'https://api.atlascloud.ai/v1', { defaultModel: 'deepseek-ai/DeepSeek-V3' }),
    openai('friendliai', 'FriendliAI', 'https://api.friendli.ai/serverless/v1', { defaultModel: 'meta-llama-3.1-70b-instruct' }),
    openai('infermatic', 'Infermatic', 'https://api.infermatic.ai/v1', { defaultModel: 'deepseek-r1' }),
    openai('mancer', 'Mancer', 'https://api.mancer.tech/v1', { defaultModel: 'deepseek-r1' }),
    openai('anyscale', 'Anyscale Endpoints', 'https://api.endpoints.anyscale.com/v1', { defaultModel: 'meta-llama/Llama-3-70b-chat-hf' }),
    openai('lepton', 'Lepton AI', 'https://{model}.lepton.run/api/v1', { needsBaseUrlOverride: true }),
    openai('baseten', 'Baseten', 'https://bridge.baseten.co/v1', { defaultModel: 'llama-3-70b' }),
    openai('runpod', 'RunPod Serverless', 'https://api.runpod.ai/v2/{endpoint}/openai/v1', { needsBaseUrlOverride: true }),
    openai('huggingface', 'Hugging Face Router', 'https://router.huggingface.co/v1', { defaultModel: 'meta-llama/Llama-3.1-8B-Instruct' }),
    openai('replicate', 'Replicate', 'https://api.replicate.com/v1', { protocol: 'custom', defaultModel: 'meta/meta-llama-3-70b-instruct' }),
    openai('github-models', 'GitHub Models', 'https://models.inference.ai.azure.com', { defaultModel: 'gpt-4o-mini' }),
    openai('nvidia-nim', 'NVIDIA NIM', 'https://integrate.api.nvidia.com/v1', { defaultModel: 'meta/llama-3.1-70b-instruct' }),
    openai('upstage', 'Upstage Solar', 'https://api.upstage.ai/v1', { defaultModel: 'solar-pro' }),
    openai('reka', 'Reka AI', 'https://api.reka.ai/v1', { defaultModel: 'reka-core' }),
    openai('ai21', 'AI21 Labs', 'https://api.ai21.com/studio/v1', { defaultModel: 'jamba-1.5-large' }),
    openai('voyage', 'Voyage AI', 'https://api.voyageai.com/v1', { defaultModel: 'voyage-3', capabilities: ['embeddings'] }),
    openai('jina', 'Jina AI', 'https://api.jina.ai/v1', { defaultModel: 'jina-embeddings-v3', capabilities: ['embeddings', 'vision'] }),
    openai('databricks', 'Databricks', 'https://{workspace}.cloud.databricks.com/serving-endpoints', { needsBaseUrlOverride: true }),
    openai('watsonx', 'IBM watsonx', 'https://{region}.ml.cloud.ibm.com/ml/v1', { protocol: 'custom', needsBaseUrlOverride: true }),
    openai('vertex-ai', 'Google Vertex AI', 'https://{region}-aiplatform.googleapis.com', { protocol: 'gemini', needsBaseUrlOverride: true }),
    openai('aws-bedrock', 'AWS Bedrock', 'https://bedrock-runtime.{region}.amazonaws.com', { protocol: 'custom', needsBaseUrlOverride: true }),

    // ── China / regional ──────────────────────────────────────────────────
    openai('dashscope', 'Alibaba DashScope', 'https://dashscope.aliyuncs.com/compatible-mode/v1', { defaultModel: 'qwen-plus' }),
    openai('moonshot', 'Moonshot Kimi', 'https://api.moonshot.cn/v1', { defaultModel: 'moonshot-v1-8k' }),
    openai('zhipu', 'Zhipu GLM', 'https://open.bigmodel.cn/api/paas/v4', { defaultModel: 'glm-4-flash' }),
    openai('baichuan', 'Baichuan', 'https://api.baichuan-ai.com/v1', { defaultModel: 'Baichuan4' }),
    openai('minimax', 'MiniMax', 'https://api.minimax.chat/v1', { defaultModel: 'abab6.5s-chat' }),
    openai('stepfun', 'StepFun', 'https://api.stepfun.com/v1', { defaultModel: 'step-1-8k' }),
    openai('yi', '01.AI Yi', 'https://api.lingyiwanwu.com/v1', { defaultModel: 'yi-large' }),
    openai('siliconflow', 'SiliconFlow', 'https://api.siliconflow.cn/v1', { defaultModel: 'Qwen/Qwen2.5-72B-Instruct' }),
    openai('volcengine', 'Volcengine Ark (Doubao)', 'https://ark.cn-beijing.volces.com/api/v3', { defaultModel: 'doubao-pro-32k' }),
    openai('hunyuan', 'Tencent Hunyuan', 'https://api.hunyuan.cloud.tencent.com/v1', { defaultModel: 'hunyuan-lite' }),
    openai('qianfan', 'Baidu Qianfan', 'https://qianfan.baidubce.com/v2', { defaultModel: 'ernie-4.0-8k' }),
    openai('spark', 'iFlytek Spark', 'https://spark-api-open.xf-yun.com/v1', { defaultModel: 'generalv3.5' }),
    openai('sensetime', 'SenseTime', 'https://api.sensenova.cn/compatible-mode/v1', { defaultModel: 'SenseChat-5' }),
    openai('grok-cn', 'Grok (Mirror)', 'https://api.grok.com/v1', { defaultModel: 'grok-beta' }),

    // ── Local runtimes ────────────────────────────────────────────────────
    local('vllm', 'vLLM', 'http://127.0.0.1:8000/v1', { defaultModel: 'default' }),
    local('lmstudio', 'LM Studio', 'http://127.0.0.1:1234/v1', { defaultModel: 'default' }),
    local('llama-cpp', 'llama.cpp', 'http://127.0.0.1:8080/v1', { defaultModel: 'default' }),
    local('localai', 'LocalAI', 'http://127.0.0.1:8080/v1', { defaultModel: 'default' }),
    local('jan', 'Jan', 'http://127.0.0.1:1337/v1', { defaultModel: 'default' }),
    local('textgen-webui', 'Text Generation WebUI', 'http://127.0.0.1:5000/v1', { defaultModel: 'default' }),
    local('koboldcpp', 'KoboldCpp', 'http://127.0.0.1:5001/v1', { defaultModel: 'default' }),
    local('tabby', 'Tabby', 'http://127.0.0.1:8080/v1', { defaultModel: 'default' }),
    local('comfyui', 'ComfyUI', 'http://127.0.0.1:8188', {
        protocol: 'custom',
        capabilities: ['image-generation', 'image-reference', 'video-generation'],
        group: 'local',
    }),

    // ── Image generation ──────────────────────────────────────────────────
    image('stability', 'Stability AI', 'https://api.stability.ai', { protocol: 'custom', defaultModel: 'sd3.5-large' }),
    image('fal', 'fal.ai', 'https://fal.run', { protocol: 'custom', defaultModel: 'fal-ai/flux/dev' }),
    image('ideogram', 'Ideogram', 'https://api.ideogram.ai', { protocol: 'custom', defaultModel: 'ideogram-v2' }),
    image('recraft', 'Recraft', 'https://external.api.recraft.ai/v1', { defaultModel: 'recraft-v3' }),
    image('leonardo', 'Leonardo AI', 'https://cloud.leonardo.ai/api/rest/v1', { protocol: 'custom', defaultModel: 'leonardo-phoenix' }),
    image('flux', 'Black Forest Labs FLUX', 'https://api.bfl.ai/v1', { protocol: 'custom', defaultModel: 'flux-pro-1.1' }),
    image('bfl', 'BFL FLUX Kontext', 'https://api.bfl.ai/v1', { protocol: 'custom', defaultModel: 'flux-kontext-pro' }),
    image('midjourney', 'Midjourney (proxy)', 'https://api.midjourney.com/v1', { protocol: 'custom', defaultModel: 'midjourney-v6' }),
    image('playground', 'Playground AI', 'https://api.playground.ai/v1', { protocol: 'custom', defaultModel: 'playground-v2.5' }),
    image('dashscope-image', 'DashScope Wanx (صور)', 'https://dashscope.aliyuncs.com/compatible-mode/v1', { defaultModel: 'wanx2.1-t2i-turbo' }),

    // ── Video generation ──────────────────────────────────────────────────
    video('kling', 'Kling AI', 'https://api.klingai.com/v1', { protocol: 'custom', defaultModel: 'kling-v1' }),
    video('runway', 'Runway', 'https://api.dev.runwayml.com/v1', { protocol: 'custom', defaultModel: 'gen3a_turbo' }),
    video('luma', 'Luma Dream Machine', 'https://api.lumalabs.ai/dream-machine/v1', { protocol: 'custom', defaultModel: 'ray-2' }),
    video('pika', 'Pika Labs', 'https://api.pika.art/v1', { protocol: 'custom', defaultModel: 'pika-1.0' }),
    video('hailuo', 'MiniMax Hailuo', 'https://api.minimax.chat/v1', { protocol: 'custom', defaultModel: 'video-01' }),
    video('veo', 'Google Veo', 'https://generativelanguage.googleapis.com', { protocol: 'gemini', defaultModel: 'veo-2' }),
    video('sora', 'OpenAI Sora', 'https://api.openai.com/v1', { defaultModel: 'sora' }),
    video('cogvideo', 'CogVideoX (محلي)', 'http://127.0.0.1:8000/v1', { protocol: 'custom', requiresApiKey: false, group: 'local', defaultModel: 'cogvideox-2b' }),

    // ── Audio ─────────────────────────────────────────────────────────────
    audio('elevenlabs', 'ElevenLabs', 'https://api.elevenlabs.io/v1', { defaultModel: 'eleven_multilingual_v2', capabilities: ['tts'] }),
    audio('playht', 'PlayHT', 'https://api.play.ht/api/v2', { defaultModel: 'PlayHT2.0', capabilities: ['tts'] }),
    audio('cartesia', 'Cartesia', 'https://api.cartesia.ai', { defaultModel: 'sonic-2', capabilities: ['tts'] }),
    audio('deepgram', 'Deepgram', 'https://api.deepgram.com/v1', { defaultModel: 'nova-2', capabilities: ['transcription', 'tts'] }),
    audio('assemblyai', 'AssemblyAI', 'https://api.assemblyai.com/v2', { defaultModel: 'best', capabilities: ['transcription'] }),
    audio('speechmatics', 'Speechmatics', 'https://asr.api.speechmatics.com/v2', { protocol: 'custom', defaultModel: 'enhanced', capabilities: ['transcription'] }),
    audio('azure-speech', 'Azure Speech', 'https://{region}.tts.speech.microsoft.com', { protocol: 'custom', needsBaseUrlOverride: true, capabilities: ['tts', 'transcription'] }),
    audio('suno', 'Suno', 'https://api.suno.ai/v1', { protocol: 'custom', defaultModel: 'chirp-v3', capabilities: ['music'] }),
    audio('udio', 'Udio', 'https://api.udio.com/v1', { protocol: 'custom', defaultModel: 'udio-1', capabilities: ['music'] }),
    audio('stability-audio', 'Stability Audio', 'https://api.stability.ai/v2beta', { protocol: 'custom', capabilities: ['music'] }),

    // ── Extra OpenAI-compatible vendors (long tail) ───────────────────────
    openai('abliteration', 'Abliteration AI', 'https://api.abliteration.ai/v1', { defaultModel: 'default' }),
    openai('ai-router', 'AI Router', 'https://api.ai-router.dev/v1', { defaultModel: 'default' }),
    openai('any-llm', 'AnyLLM', 'https://api.anyllm.ai/v1', { defaultModel: 'default' }),
    openai('cloudru', 'Cloud.ru', 'https://foundation-models.api.cloud.ru/v1', { defaultModel: 'default' }),
    openai('galadriel', 'Galadriel', 'https://api.galadriel.com/v1', { defaultModel: 'default' }),
    openai('inference-net', 'Inference.net', 'https://api.inference.net/v1', { defaultModel: 'default' }),
    openai('ionos', 'IONOS AI Model Hub', 'https://openai.inference.de-txl.ionos.com/v1', { defaultModel: 'meta-llama/Llama-3.3-70B-Instruct' }),
    openai('llamagate', 'LlamaGate', 'https://api.llamagate.io/v1', { defaultModel: 'default' }),
    openai('nanogpt', 'NanoGPT', 'https://nano-gpt.com/api/v1', { defaultModel: 'default' }),
    openai('octoai', 'OctoAI', 'https://text.octoai.run/v1', { defaultModel: 'default' }),
    openai('openpipe', 'OpenPipe', 'https://api.openpipe.ai/api/v1', { defaultModel: 'default' }),
    openai('scaleway', 'Scaleway Generative APIs', 'https://api.scaleway.ai/v1', { defaultModel: 'llama-3.3-70b-instruct' }),
    openai('targon', 'Targon', 'https://api.targon.com/v1', { defaultModel: 'default' }),
    openai('zuki', 'Zuki', 'https://api.zuki.ai/v1', { defaultModel: 'default' }),
    openai('nano-gpt', 'Nano-GPT Mirror', 'https://nano-gpt.com/api/v1', { defaultModel: 'default' }),
    openai('litellm', 'LiteLLM Proxy', 'http://127.0.0.1:4000/v1', { requiresApiKey: false, group: 'local', defaultModel: 'default' }),
    openai('openwebui', 'Open WebUI', 'http://127.0.0.1:3000/api', { requiresApiKey: false, group: 'local', defaultModel: 'default' }),
];

const PRESET_MAP = new Map(PROVIDER_PRESETS.map((preset) => [preset.id, preset]));

/** Legacy/alias ids that map onto a canonical preset. */
const KIND_ALIASES: Record<string, string> = {
    'google': 'gemini',
    'google-gemini': 'gemini',
    'claude': 'anthropic',
    'grok': 'xai',
    'kimi': 'moonshot',
    'glm': 'zhipu',
    'qwen': 'dashscope',
    'doubao': 'volcengine',
    'ernie': 'qianfan',
    'workers-ai': 'cloudflare',
    'azure': 'azure-openai',
    'bedrock': 'aws-bedrock',
    'vertex': 'vertex-ai',
    'flux-pro': 'flux',
    'kontext': 'bfl',
    'eleven': 'elevenlabs',
};

/** Optional runtime extension (deployments can ship extra presets as JSON). */
function extraPresets(): ProviderPreset[] {
    const raw = process.env.PROVIDER_CATALOG_EXTRA_JSON?.trim();
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item): item is ProviderPreset => Boolean(item && typeof item.id === 'string' && typeof item.label === 'string'));
    } catch {
        return [];
    }
}

function allPresets(): ProviderPreset[] {
    const extra = extraPresets();
    return extra.length ? [...PROVIDER_PRESETS, ...extra] : PROVIDER_PRESETS;
}

export function normalizeProviderKind(kind: string): string {
    const key = kind.trim().toLowerCase();
    return KIND_ALIASES[key] ?? key;
}

export function getPreset(kind: string): ProviderPreset | undefined {
    const normalized = normalizeProviderKind(kind);
    return PRESET_MAP.get(normalized) ?? allPresets().find((preset) => preset.id === normalized);
}

export function listPresets(): ProviderPreset[] {
    return allPresets();
}

export function presetsByCapability(capability: ProviderCapability): ProviderPreset[] {
    return allPresets().filter((preset) => preset.capabilities.includes(capability));
}

export function protocolFor(kind: string): ProviderProtocol {
    return getPreset(kind)?.protocol ?? 'openai';
}

export function capabilitiesFor(kind: string): ProviderCapability[] {
    return getPreset(kind)?.capabilities ?? ['text'];
}

export function supportsCapability(kind: string, capability: ProviderCapability): boolean {
    return capabilitiesFor(kind).includes(capability);
}

export function requiresApiKey(kind: string): boolean {
    return getPreset(kind)?.requiresApiKey ?? true;
}

export function defaultsFor(kind: string): { baseUrl: string; model: string } | undefined {
    const preset = getPreset(kind);
    if (!preset) return undefined;
    return { baseUrl: preset.defaultBaseUrl, model: preset.defaultModel ?? '' };
}
