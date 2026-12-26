# AI Gateways and Provider Routing

VideoAI separates three things that are easy to confuse:

1. **Gateways** aggregate several upstream models behind one OpenAI-compatible endpoint
   (FreeLLMAPI, OmniRoute, FreeLLMAPI Extended, Free LLM Gateway, freellmpool).
2. **Direct providers** expose one vendor each (OpenAI, Anthropic, Gemini, Ollama, Groq, ...).
3. **Routing** decides which provider and model serves the next request.

All three share one registry (`AiProviderRepository`), one encrypted credential store, and
one gateway (`src/services/llm/gateway.ts`). Feature code must call `llmGateway.complete()`
instead of provider HTTP directly.

## UI

- `/ai-providers` — full manager, opening on the **direct provider catalog (116 presets)**
  with search and category filters; the gateway tab holds the five routing gateways. Also
  includes routing policy, usage stats, credentials, model discovery, connection test,
  image smoke test, and visual identity. Choosing a catalog card pre-fills the add form.
- `/settings#gateways` — the same manager embedded in the Settings Center, scoped to the
  gateway group, next to the global rotation policy. It links to the full catalog for direct
  providers.

Both screens use `src/views/components/ai-provider-manager.ts`; there is no second
implementation to keep in sync.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/ai/providers` | Public provider list (no secrets) |
| POST | `/api/ai/providers` | Add provider (`kind`, `baseUrl`, `model`, `apiKey`, `priority`, `autoModel`, ...) |
| PATCH | `/api/ai/providers/:id` | Edit provider |
| DELETE | `/api/ai/providers/:id` | Delete provider after confirmation |
| POST | `/api/ai/providers/reorder` | Set priority order |
| POST | `/api/ai/providers/:id/test` | Connection test |
| GET | `/api/ai/providers/:id/models` | Discover models |
| POST | `/api/ai/providers/:id/test-image` | One real image call through the image adapter |
| GET/POST/DELETE | `/api/ai/providers/:id/credentials[/:credentialId]` | Multi-key management |
| POST | `/api/ai/providers/:id/exclude` \| `/include` | Temporary exclusion |
| GET | `/api/ai/routing` | Policy, cursor, usage log, per-provider stats |
| PATCH | `/api/ai/routing` | Update policy |
| POST | `/api/ai/routing/reset` | Reset the round-robin cursor |
| DELETE | `/api/ai/routing/logs` | Clear the usage log |
| POST | `/api/ai/complete` | Unified text completion through routing |

## Testing a provider

Every provider card (gateway or direct) has its own **اختبار المزوّد** button. It makes a
real request, not a reachability ping:

- text/vision providers: one `chat/completions` call that must return non-empty `OK`;
- image-only providers: one throwaway image through the configured image adapter;
- other kinds: model discovery as a signed reachability check.

The result shows the mode, model, latency, and reply snippet (or the exact failure), updates
the provider's status badge and `lastTestAt`, and stays visible while the list refreshes.
`اختبار صورة` remains available when an image path needs testing explicitly.
`POST /api/ai/complete` with `providerId` is still the separate end-to-end text generation test.

## Safe credentials

- Keys are encrypted with AES-256-GCM using `AI_PROVIDER_ENCRYPTION_KEY`.
- Set the key once and keep a backup: changing it makes stored keys unreadable.
- The public API returns `hasApiKey` and a hint (`••••1234`), never the value.
- A provider may hold several keys; the least-recently-used healthy key is used first and a
  failing key cools down before retrying (`AI_PROVIDER_KEY_COOLDOWN_MS`, default 60s).
- Never put a literal key in `imageAdapter`, headers, logs, or Git. Use `{{apiKey}}`.
- Settings export contains studio settings, presets, and project overrides only; it does not
  export provider credentials.

## Rotation and failover

Policy stored in `workspace/catalog/llm-routing.json`:

```json
{
  "enabled": true,
  "mode": "round-robin",
  "scope": "provider",
  "maxAttempts": 3,
  "retryDelayMs": 500,
  "modelRotation": false
}
```

- `mode: "round-robin"` advances the provider cursor after every **successful** request.
- `mode: "auto-routing"` sends `model: "auto"` when the provider declares `autoModel`, letting
  the gateway choose; otherwise the provider's configured model is used.
- The cursor persists across restarts, so a restart never restarts rotation from zero.
- On a retryable failure the next eligible provider is tried up to `maxAttempts`; partial or
  empty responses are not successes.
- A provider is skipped while `excludedUntil` is in the future. Exclusions and per-provider
  success/failure counters live in the same file and are shown in the UI.
- Provider rotation and model rotation inside one provider are separate switches
  (`scope`/`modelRotation`) on purpose.
- The usage log records provider, model, task, latency, tokens, and outcome per request.

## Local Ollama

Ollama stays a first-class provider at `http://127.0.0.1:11434`:

- register it as a direct provider or let the UI discover it;
- choose a local model such as `qwen2.5:1.5b`;
- use it manually, or as the last fallback when external gateways fail;
- run `ollama serve` and `ollama pull <model>` before testing.

Vision requests intentionally bypass the text gateway (`generateContentWithImage` in
`src/lib/ollama-client.ts`) because the chat contract is text-only; this is the documented
exception, not a second routing system.

## Running FreeLLMAPI and OmniRoute

Both are OpenAI-compatible servers. Keep each service on its own port:

```bash
# example ports; follow each project's own README for its start command
FreeLLMAPI  -> http://127.0.0.1:3001/v1
OmniRoute   -> http://127.0.0.1:3102/v1
Ollama      -> http://127.0.0.1:11434
VideoAI     -> http://127.0.0.1:3003   (the portal; never point FreeLLMAPI here)
```

Add each gateway in `/ai-providers`, paste its unified key, test the connection, discover
models, then set priority. FreeLLMAPI defaults to `http://127.0.0.1:3001/v1` (override with `FREELLMAPI_URL`); VideoAI defaults
to port 3003. Keep the encryption key stable:

```bash
export AI_PROVIDER_ENCRYPTION_KEY="a-long-stable-secret"
export AI_PROVIDER_STORAGE=sqlite   # optional, when the web app and CLI share the catalog
```

### FreeLLMAPI specifics

- Provider kind: `freellmapi`; default URL `http://127.0.0.1:3001/v1` (`FREELLMAPI_URL` overrides).
- Model discovery: `GET /v1/models` with `Authorization: Bearer <unified key>`.
- Chat: `POST /v1/chat/completions` with `stream: false`.
- Production callers (`AgentBrain`, script/metadata/scene/timeline tasks, `/api/ai/complete`)
  all use `llmGateway.complete()`; none open a second provider client.
- `401` and `403` stop the request and return the provider's auth error; VideoAI does **not**
  hide it by falling back. `429` and `5xx` remain retryable and may fall back to Ollama or
  another enabled provider.
- Current callers expect a complete text response, so streaming is not used. The adapter
  can add SSE later without changing the routing contract; a partial stream is never treated
  as success.
- Provider errors and usage-log entries are redacted before reaching the API or logs.

## Verification performed

A two-gateway end-to-end run (fake OpenAI-compatible servers) confirmed:

- provider A → provider B on consecutive successful calls;
- automatic failover to B when A returned errors, with `attempts: 2`;
- persisted cursor across a server restart;
- usage log and per-provider success/failure counters;
- credential add/delete with no key present in any API response.

A real HTTP mock on port 3002 and VideoAI on its independent portal port confirmed:

- model discovery returned `free-fast` and `auto` with the Bearer key;
- the provider test and `/api/ai/complete` both generated a real chat response;
- a wrong unified key returned HTTP 401 and did not call the healthy provider;
- no key appeared in the API error or the routing log.

Real external generation and real Ollama were not exercised in the CI sandbox; the commands
above are the acceptance test to run on Termux.

## Registering FreeLLMAPI on the device (no key in repo)

The gateway key is never committed. Register it once on the phone/PC so it is
stored encrypted in the same provider store the AI center uses:

```bash
export FREELLMAPI_URL=http://127.0.0.1:3001/v1   # optional, this is the default
export FREELLMAPI_KEY=...                        # required, never printed
npx tsx scripts/setup-freellmapi.ts --test
```

`--test` performs one real request (only when you add it) and prints the model
count plus a short reply. The script prints the provider id, base URL and
`hasApiKey` only — never the key. A gateway (FreeLLMAPI) is **chat-only**: it is
used for text/models, never as an image source.

## Image providers (independent of the chat default)

- The default image engine is image generation per scene. The video engine is
  attempted only when `preferVideo` is requested and a video provider exists.
- **Settings → مكتبة الوسائط → مزوّد توليد الصور** stores
  `media.imageProviderId`. Empty means "automatic": the default image provider
  first, then local providers.
- When a provider is picked explicitly, only local providers may be tried as a
  fallback. A second **paid** provider is used only when
  `IMAGE_ALLOW_PAID_FALLBACK=true`, so a failed scene never silently spends on
  another vendor.
- Chat-only providers (e.g. `freellmapi`) are skipped for image generation even
  though they speak the OpenAI protocol.
- Strict mode failures name every provider that was tried and why it failed,
  with keys redacted.

## Ollama discovery

`POST /api/ai/ollama/discover` tries `OLLAMA_HOST` → `OLLAMA_URL` →
`OLLAMA_BASE_URL` → `http://127.0.0.1:11434` → `http://localhost:11434`
(unless a URL is supplied). It merges `/api/tags` with `/v1/models`, records
each model's parameter size when available, and on total failure returns the
addresses it tried plus a Termux hint instead of a bare connection error.
