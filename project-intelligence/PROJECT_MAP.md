# PROJECT_MAP

**Purpose:** where everything lives and what it is responsible for. Use this before touching
code; it is faster than reading the tree.

**Baseline:** branch `main`, commit `2ad6d2d` (2026-12-08). 1,148 tracked files.

---

## 1. Entry points

| Entry | File | Invoked by | Responsibility |
|---|---|---|---|
| HTTP server | `src/server.ts` → `src/app.ts` | `npm run dev` | Express app: portal, API, static media |
| HTTP bootstrap | `src/adapters/http/server-bootstrap.ts` | `src/server.ts` | Listener setup, port resolution (`AVG_PORT`/`PORT`) |
| CLI | `src/cli.ts` | `npm run generate`, `resume`, `batch`, `segment` | Legacy batch pipeline |
| Agentic CLI | `bin/agentic-run.ts`, `src/adapters/cli/agentic-*.ts` | `npm run agentic*`, `onetake` | Agent-controlled pipeline |
| MCP server | `src/mcp-server.ts` | `npm run mcp`, `bin/mcp.js` | 59 registered tools for Claude/OpenClaw/Codex |
| Electron | `electron/electron-main.ts` | `npm run electron:dev` | Desktop shell + bundled server |
| Render | `src/render.ts` | CLI/HTTP | Remotion render driver |

## 2. Layering (hexagonal, enforced by convention)

```
adapters  →  application  →  lib / agentic  →  infrastructure
   ↑                              ↑
   └──── shared (contracts, runtime, logging, http) ────┘
```

| Layer | Path | Rule |
|---|---|---|
| Adapters | `src/adapters/{http,cli,mcp}` | Thin. No business logic. No direct ffmpeg/provider calls. |
| Application | `src/application/*-app.service.ts` | Orchestration. `pipeline-app.service.ts` is the single pipeline entry. |
| Domain | `src/lib/*`, `src/agentic/*` | Runtime-agnostic (no Express/Electron imports). |
| Infrastructure | `src/infrastructure/{persistence,filesystem}` | Job store, local FS adapters. |
| Shared | `src/shared/*` | Contracts (`job.contract.ts`), `runtime/paths.ts`, logging, HTTP helpers. |
| Services | `src/services/{ai,env,health,job,video}.service.ts` | Cross-cutting services. |
| Speech | `src/speech/*` | TTS backends, Python shims, MCP sub-server. |
| Views | `src/views/home/*` | Portal HTML/JS served by Express. |
| Render | `remotion/*` (18 files) | React compositions: `MainVideo.tsx`, `AgenticVideo.tsx`, captions, transitions. |

## 3. Directory index

| Path | Contents | Notes |
|---|---|---|
| `src/agentic/pipeline/` | `plan.ts`, `acquire.ts`, `verify.ts`, `gate.ts`, `gateway.ts`, `asset-validators.ts` | Core agentic flow |
| `src/agentic/operations/` | 68 files | FFmpeg edit/caption/audio/critique operations |
| `src/agentic/media/` | 25 files | Asset prep, TTS, render, export |
| `src/agentic/plugins/` | 33 files | Media source plugins |
| `src/agentic/timeline/` | 12 files | Multi-track timeline IR |
| `src/agentic/orchestrator/` | 15 files | Director intelligence, sequencing |
| `src/agentic/delivery/` | 4 files | Publish, archive, revision |
| `src/lib/free-media/`, `free-image/`, `free-video/`, `free-sfx/`, `stock-sources/` | Free source clients | Openverse, Wikimedia, Internet Archive, ccMixter |
| `src/lib/visual-fetcher/` | Vision verification | Ollama/Gemini scoring |
| `src/music-system/` | Music resolution + ducking | bundled → local → ccmixter → IA → procedural |
| `src/speech/` | Voicebox/Kokoro/XTTS/edge-tts backends | Python shims in `mcp_shim/`, `pyi_hooks/` |
| `remotion/` | Compositions | `Root.tsx` registers all |
| `electron/` | Desktop shell | `server-manager.ts`, `ipc.ts` |
| `bin/` | Operator scripts | `agentic-run.ts`, `doctor.ts`, `onetake.ts` |
| `scripts/` | Build/verify tooling | `check-coverage.mjs`, `gen-mcp-doc.mjs`, `verify-visual.ts` |
| `sub-modules/` | Optional external integrations | `youtube-upload`, `free-music-module`, `free-video-gen-lab`, `video-downloader`, `free-image-search` |
| `input/` | User inputs | `scripts/input-scripts.json`, `visuals/`, `bgm/` |
| `output/` | Generated videos | Not committed |
| `tests/` | Integration/E2E tests | `agentic/e2e/pipeline.test.ts` is the render E2E |
| `docs/` | 80 documents | See §5 |
| `skills/` | Agent skill packs | `agentic-video`, `cli-operations`, `generate-script` |
| `prompts/`, `examples/`, `samples/` | Content and fixtures | — |

## 4. Key configuration

| Concern | Mechanism |
|---|---|
| Runtime env | `.env` (template: `.env.example`, 10.7 KB) |
| Port | `AVG_PORT` > `PORT` > 3001 |
| Bind | `HOST` (default `127.0.0.1`) |
| Paths | `src/shared/runtime/paths.ts`, `src/lib/path-safety.ts` |
| Provider selection | `AI_PROVIDER`, `TTS_PROVIDER`, `AI_GATEWAY_TYPE` |
| Feature flags | `OPENVERSE_ENABLED`, `MUSIC_ENABLED`, `UPLOAD_POST_ENABLED`, `ALLOW_UNSAFE_*` |
| Persistence | `src/infrastructure/persistence/job-store.ts` |

## 5. Documentation map (the 12 most useful of 80)

| Doc | Use it for |
|---|---|
| `README.md` | Product overview, quick start, features |
| `AGENT_EXECUTION_GUIDE.md` (36 KB) | Step-by-step agent execution plan |
| `docs/AGENTS.md` | Agent-facing conventions, commands, pitfalls |
| `docs/ARCHITECTURE.md` | Current structure and layer responsibilities |
| `docs/ARCHITECTURE_REFACTOR_ROADMAP.md` | Why the refactor happened; anti-drift rules |
| `docs/TESTING.md` | How to test everything; known skips |
| `docs/API.md` | HTTP API reference (hand-written) |
| `docs/MCP_TOOL_REFERENCE.md` | Generated MCP tool list |
| `docs/ENVIRONMENT.md` | Env var reference |
| `docs/ROADMAP.md` | Version milestones |
| `docs/AVS_BUG_HUNT_REPORT.md` | Proven bug-fix methodology |
| `docs/IMPROVEMENT_ASSESSMENT.md` | Self-assessment of gaps |

## 6. Where to add things

| You want to… | Touch |
|---|---|
| Add a media source | `src/agentic/plugins/<name>.ts` + register in the plugin list; add a test |
| Add a TTS backend | `src/speech/backends/` + `TTS_PROVIDER` switch |
| Add an HTTP endpoint | `src/adapters/http/api-routes.ts` (controller + route), then `docs/API.md` |
| Add an MCP tool | `src/adapters/mcp/register-*.ts`, then `npm run gen:mcp-doc` |
| Change rendering | `remotion/*` + `src/render.ts`; re-run `npm run verify:visual` |
| Change the pipeline order | **Only** `src/application/pipeline-app.service.ts` |
| Add a quality gate | `src/agentic/pipeline/gate.ts` + the gate table in `docs/AGENTS.md` |
