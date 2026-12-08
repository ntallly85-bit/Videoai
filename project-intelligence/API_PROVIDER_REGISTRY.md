# API_PROVIDER_REGISTRY

Inventory of every external service the product can talk to, how it authenticates, how it
should be classified, and where it is wired in code.

Source of truth for env var names: `.env.example` `[E]`. Code touchpoints are directory-level
facts verified by inspection `[E]`; exact function names are intentionally omitted where not
verified.

---

## 0. Classification taxonomy

| Class | Meaning | Routing rule |
|---|---|---|
| `LOCAL` | Runs on the user's machine; no network, no key | Always allowed, preferred first |
| `FREE` | Public endpoint, no key | Allowed by default |
| `FREE_WITH_KEY` | Free tier behind a free API key | Allowed when the key is present |
| `FREE_WITH_QUOTA` | Free tier with a hard daily/monthly cap | Allowed with a local quota counter |
| `TRIAL` | Time-limited free access | Treated as cost-bearing; explicit opt-in |
| `PAID` | Billed per use | **Never** selected without an explicit enable flag |
| `UNKNOWN` | Not classified yet | Treated as cost-bearing |

**Global invariant:** resolution order is always
`LOCAL → FREE → FREE_WITH_KEY → FREE_WITH_QUOTA → PAID`, and a request is never promoted to a
more expensive class to satisfy a request that a cheaper class already satisfies.

---

## 1. Visual media providers

| Provider | Env / auth | Class | Notes | Code |
|---|---|---|---|---|
| Local visuals | `input/visuals/` | LOCAL | Always available, highest priority | `src/lib/path-safety.ts`, `src/lib/free-media/` |
| Bundled media pack | none | LOCAL | CC0 offline pack shipped in repo | `assets/`, `src/agentic/media/bundled-*` |
| Openverse | `OPENVERSE_ENABLED=true` | FREE | Default free fallback; CC-licensed | `src/lib/free-image/`, `src/lib/free-media/` |
| Wikimedia Commons | none | FREE | Network-dependent tests skip when unreachable | `src/lib/free-media/` |
| Internet Archive | none | FREE | Public domain | `src/lib/free-media/` |
| Pexels | `PEXELS_API_KEY` | FREE_WITH_KEY | Primary quality source; free key | `src/lib/stock-sources/` |
| Pixabay | `PIXABAY_API_KEY` | FREE_WITH_KEY | Images/video only — **no audio API (403)** | `src/lib/stock-sources/` |
| Plugin sources | plugin-specific | varies | 33 plugins under `src/agentic/plugins/` | `src/agentic/plugins/` |

**Gotcha (documented by the project):** Pixabay returns 403 for audio; the music system
deliberately does not use it. `[C]` (`.env.example`)

## 2. Music providers

Resolution chain, in order: **bundled → local → ccMixter → Internet Archive → procedural**.

| Provider | Env / auth | Class | Notes |
|---|---|---|---|
| Bundled MP3 pack | none | LOCAL | 5 ambient tracks, offline `[C]` |
| `input/bgm/` | none | LOCAL | User-supplied |
| ccMixter | none | FREE | CC-licensed; real music |
| Internet Archive | none | FREE | Public domain |
| Procedural | none | LOCAL | ffmpeg-generated tones; always works |

Config: `MUSIC_ENABLED`, `MUSIC_CACHE_DIR`, `MUSIC_PROVIDER_TIMEOUT`, `MUSIC_PARALLEL` `[E]`
Code: `src/music-system/providers/`, `src/music-system/processing/`

## 3. Speech (TTS) providers

| Provider | Env / auth | Class | Notes | Code |
|---|---|---|---|---|
| Voicebox / Kokoro | none (default) | LOCAL | In-repo `src/speech/`; zero-config | `src/speech/backends/` |
| Edge-TTS | `EDGE_TTS_PATH` optional | FREE | Python `edge-tts`; network | `src/speech/backends/` |
| XTTS | `XTTS_API_URL` | LOCAL | Local HTTP service; voice cloning | `src/speech/backends/` |
| OpenAI-compatible local (Kokoro-FastAPI) | `OPENAI_LOCAL_TTS_URL`, `OPENAI_LOCAL_TTS_API_KEY` | LOCAL | e.g. port 8880 | `src/speech/backends/` |
| ElevenLabs | `ELEVENLABS_API_KEY` | PAID | Optional premium voices | `src/speech/backends/` |
| SiliconFlow | `SILICONFLOW_API_KEY` | PAID | Chinese-optimised | `src/speech/backends/` |

Selection: `TTS_PROVIDER` ∈ `{voicebox, edge-tts, xtts, openai-local, elevenlabs, siliconflow}`.
Default when unset is `voicebox`, falling back to `edge-tts` if the backend cannot start `[C]`.

## 4. Vision / LLM providers

| Provider | Env / auth | Class | Notes | Code |
|---|---|---|---|---|
| Ollama (`moondream`) | `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | LOCAL | Default `AI_PROVIDER=ollama` | `src/services/ai.service.ts`, `src/lib/visual-fetcher/` |
| Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL` | FREE_WITH_QUOTA | Default model `gemini-2.5-flash` | `src/services/ai.service.ts` |
| OpenRouter | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_VISION_MODEL` | FREE_WITH_KEY / PAID | Class depends on model | `src/agentic/ai/` |
| AI gateway | `AI_GATEWAY_TYPE`, `AI_GATEWAY_BASE_URL`, `AI_GATEWAY_API_KEY`, `AI_GATEWAY_MODEL` | varies | See gateway table below | `src/services/ai.service.ts` |

### 4.1 Supported AI gateways (`AI_GATEWAY_TYPE`)

`cloudflare`, `ollama`, `litellm`, `oneapi`, `modelscope`, `aihubmix`, `aimlapi`, `evolink`,
`groq`, `pollinations` `[E]` (`.env.example`)

| Gateway | Class | Note |
|---|---|---|
| `ollama` | LOCAL | Self-hosted |
| `pollinations` | FREE | No key |
| `groq` | FREE_WITH_KEY | Fast inference, free tier |
| `cloudflare` | FREE_WITH_QUOTA | Workers AI quota |
| `modelscope` | FREE_WITH_QUOTA | — |
| `litellm`, `oneapi` | LOCAL/varies | Self-hosted proxies |
| `aihubmix`, `aimlapi`, `evolink` | PAID | Aggregators |

## 5. Publishing providers

| Provider | Env / auth | Class | Notes |
|---|---|---|---|
| upload-post | `UPLOAD_POST_API_KEY`, `UPLOAD_POST_USERNAME` | PAID (third-party) | `UPLOAD_POST_ENABLED=false` by default; TikTok/Instagram/YouTube Shorts |
| YouTube Data API v3 | `YOUTUBE_ACCESS_TOKEN` | FREE_WITH_QUOTA | Adapter in `sub-modules/youtube-upload/`; dry-run supported |

**Rule:** publishing is never automatic. `UPLOAD_POST_AUTO_UPLOAD=false` by default, and an
agent must obtain explicit confirmation before publishing.

## 6. Local generative AI (optional, user-installed)

| Tool | Purpose | Class | Install |
|---|---|---|---|
| ComfyUI | Image / image-to-video | LOCAL | Manual (`git clone`) `[C]` |
| CogVideoX (diffusers) | Text-to-video | LOCAL | `pip install diffusers transformers accelerate torch` `[C]` |
| AnimateDiff | Image-to-video | LOCAL | Manual |
| Real-ESRGAN | Upscale 2×–4× | LOCAL | `pip install realesrgan basicsr` `[C]` |
| rembg | Background removal | LOCAL | `pip install rembg` `[C]` |

Code: `sub-modules/free-video-gen-lab/`, `src/adapters/cli/agentic-image.ts`,
`src/adapters/cli/agentic-audio.ts`, `npm run agentic:upscale`, `npm run agentic:remove-bg`.

---

## 7. Required behaviour for every provider

| # | Requirement |
|---|---|
| P-1 | Declared in one registry with `id`, `kind`, `classification`, `credential_env`, `capabilities`, `pricing` |
| P-2 | Missing credential ⇒ provider is *skipped*, never a crash |
| P-3 | Every call has a timeout (`*_TIMEOUT_MS` convention) |
| P-4 | Failures are recorded with the provider id and a redacted reason |
| P-5 | `PAID` requires an explicit enable flag **and** a present key |
| P-6 | Fallback is ordered and deterministic |
| P-7 | Consecutive failures open a circuit; after a cooldown a single trial is allowed |
| P-8 | Usage is recorded locally (provider, model, tokens, cost, latency, status) |
| P-9 | No credential ever reaches a log line, an API response, or `output/` |
| P-10 | Free-tier quota providers have a local counter and a documented ceiling |

## 8. Gaps in the current implementation

| Gap | Evidence | Target phase |
|---|---|---|
| No single registry (providers chosen by three different env switches) | `.env.example` | P2 |
| No circuit breaker for media/LLM providers | none found in `src/lib/*` | P2 |
| No cost/quota accounting | none found | P2 |
| Provider capability is implicit (caller knows which provider does vision) | `src/services/ai.service.ts` | P2 |
| Gateway list is a string switch, not data | `.env.example` | P2 |

## 9. How to add a provider (target contract)

1. Add an entry to `src/shared/providers/registry.ts` with classification, credential env,
   capabilities and pricing.
2. Implement one adapter function with a timeout and error mapping.
3. Add a test that (a) the provider is skipped without its key, (b) it is not selected for a
   `PAID` request without the flag, (c) fallback works when it returns 5xx.
4. Document the env var in `.env.example` and `docs/ENVIRONMENT.md`.
5. Never touch pipeline files.
