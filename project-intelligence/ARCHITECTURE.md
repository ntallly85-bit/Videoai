# ARCHITECTURE

Condensed architectural reference for day-to-day work. The authoritative long-form document
remains `docs/ARCHITECTURE.md`; this file records the invariants and the *why*.

---

## 1. Shape

Hexagonal (ports and adapters) with four runtime adapters over one application core.

```
  HTTP/portal ─┐
  CLI ─────────┤
  MCP ─────────┼──▶ PipelineAppService ──▶ job orchestration ──▶ output/
  Electron ────┘         │
                         ├──▶ src/lib/*      (parsers, fetchers, verifiers)
                         ├──▶ src/agentic/*  (plan, acquire, verify, gate, operations)
                         ├──▶ src/speech/*   (TTS backends)
                         └──▶ remotion/*     (composition)  ──▶ src/render.ts ──▶ MP4
```

Rule quoted from the project: *"all runtime inputs → PipelineAppService → shared job
orchestration → consistent output. No runtime should implement its own pipeline lifecycle."*
`[C]` (`docs/ARCHITECTURE.md`)

## 2. Why hexagonal here

The repository previously risked **logic drift**: a fix landing in the HTTP path but not the
CLI or MCP path. `docs/ARCHITECTURE_REFACTOR_ROADMAP.md` names this explicitly as the main
architectural risk and prescribes "one repo, one shared core, many thin adapters" over a repo
split. `[C]`

Consequence for any change: if you find yourself writing pipeline sequencing inside an
adapter, stop. Put it in `src/application/pipeline-app.service.ts`.

## 3. Agentic pipeline flow

```
topic/script
   │
   ├─ plan      src/agentic/pipeline/plan.ts        scenes, durations, keywords, voice
   ├─ acquire   src/agentic/pipeline/acquire.ts     plugin ladder, downloads, cache
   ├─ verify    src/agentic/pipeline/verify.ts      signal checks (+ optional vision)
   ├─ gate      src/agentic/pipeline/gate.ts        X1–X6 pre-render, X7–X15 post-render
   └─ render    src/agentic/media/render.ts → remotion/
```

**Gates are the safety contract.** Pre-render X1–X6: duration alignment, every scene has an
approved visual, no unresolved decisions, caption sync, runtime within limit, attribution
complete. Post-render X7–X15: valid file, duration match, audio present, no long black frames,
no frozen frames, loudness in range, no clipping, valid dimensions, web-compatible codec. X16
is opt-in AI verification. `[C]` (`docs/AGENTS.md`)

**Invariant:** a gate failure blocks output. Never "warn and continue" to make a render pass.

## 4. Runtime-specific notes

| Runtime | Must not do | Why |
|---|---|---|
| HTTP | Hold pipeline state in memory between requests | Job store is the source of truth (`src/infrastructure/persistence/job-store.ts`) |
| CLI | Assume a TTY (progress output must degrade) | Used by CI and agents |
| MCP | Block on long renders without progress reporting | Agents need incremental feedback; long calls time out |
| Electron | Import Node-only modules into the renderer process | Context isolation; use `ipc.ts` |

## 5. Cross-cutting concerns

| Concern | Module | Notes |
|---|---|---|
| Path safety | `src/lib/path-safety.ts` | All user-supplied paths resolved here |
| Runtime paths | `src/shared/runtime/paths.ts` | `input/`, `output/`, `workspace/` roots |
| Logging | `src/shared/logging/runtime-logging.ts` | `ERROR_SANITIZE` strips secrets |
| Request context | `src/middleware/request-context.ts` | Correlation ids, timings |
| Rate limiting | `src/middleware/rate-limit.ts` | Portal/API protection |
| Local-only guard | `src/middleware/local-only.ts` | Admin/unsafe routes |
| Health | `src/services/health.service.ts` | `/health`, `EXPOSE_HEALTH_DETAILS` |
| Env access | `src/services/env.service.ts` | Central env reads (no scattered `process.env`) |
| AI access | `src/services/ai.service.ts` | Ollama/Gemini/gateway selection |
| Jobs | `src/services/job.service.ts` | Queue, concurrency (`MAX_CONCURRENT_JOBS`) |

## 6. Extension points

| Extension | Contract |
|---|---|
| Media plugin | `src/agentic/plugins/` — implement the plugin interface, register in the plugin index |
| TTS backend | `src/speech/backends/` — implement the backend interface, add to `TTS_PROVIDER` |
| Quality gate | `src/agentic/pipeline/gate.ts` — add check + document it in `docs/AGENTS.md` |
| MCP tool | `src/adapters/mcp/register-*.ts` — then regenerate `docs/MCP_TOOL_REFERENCE.md` |
| HTTP route | `src/adapters/http/api-routes.ts` — controller in the same folder |

## 7. Proposed additions (not yet implemented)

These are specified in `OPENHANDS_MASTER_SPECIFICATION.md` §4.2 and are the only sanctioned
structural changes:

```
src/shared/providers/registry.ts     provider catalogue (classification, pricing, capabilities)
src/shared/providers/router.ts       ordered fallback + circuit breaker
src/shared/providers/health.ts       probe + breaker state
src/shared/providers/accounting.ts   local usage/cost ledger
src/adapters/http/openapi.ts         generated OpenAPI document
```

Constraint: these live in `shared/`, so every runtime benefits without touching adapters.

## 8. Anti-patterns observed in the wild here (avoid)

1. **Provider branching by string switch** (`AI_GATEWAY_TYPE`) — replace with registry data.
2. **Numbers in prose** ("947+ tests") — generate them.
3. **Runtime-specific pipeline logic** — the refactor removed most of it; do not reintroduce it.
4. **Silent degradation** — always record *why* a source/gate was skipped, in the run log.
