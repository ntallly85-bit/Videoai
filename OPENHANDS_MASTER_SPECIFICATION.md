# OPENHANDS MASTER SPECIFICATION

**Repository:** `ntallly85-bit/Videoai` (branch `main`, commit `2ad6d2d`)
**Product name in-tree:** Automated Video Generator (`package.json` → `"automated-video-generator"`, version `5.0.0`)
**Document type:** Master development specification, derived from repository evidence only
**Author:** OpenHands (autonomous project director), created by inspection — no source code was modified
**Status of this document:** v1.0, baseline. Supersedes nothing; this is the first engineering memory for this repository.

---

## 0. How to read this document

Every claim carries an evidence marker:

| Marker | Meaning |
|---|---|
| `[E]` | Directly observed in the repository (file, count, command output) |
| `[C]` | Stated by the project's own documentation or CI configuration |
| `[I]` | Inferred by reasoning from `[E]`/`[C]` facts |
| `[?]` | Unknown — cannot be determined from the repository; recorded as an uncertainty |

Every capability carries a status:

| Status | Meaning |
|---|---|
| ✅ Verified | I executed or statically confirmed the behaviour in this environment |
| 🟨 Implemented, unverified | Code exists and is covered by in-repo tests, but **I did not run it** (dependency installation was out of scope for this task) |
| 🟧 Partial | Exists but incomplete, one-runtime-only, or explicitly documented as unfinished |
| ⬜ Missing | No implementation found |
| 🔵 Planned | Only described in `docs/ROADMAP.md` or equivalent |
| ⛔ Blocked | Cannot be assessed until a prerequisite is available |

**Critical honesty note.** This session was a documentation and discovery task. I did **not**
install dependencies, run the test suite, render a video, or call any paid API. Therefore no
runtime claim below is marked ✅. Where the project claims a test result, it is quoted as `[C]`
and treated as *unverified*.

---

## 1. Project mission and objectives

### 1.1 What the product is

Automated Video Generator is a **free, self-hosted, open-source text-to-video pipeline**. A
text script (or JSON job, or a topic) becomes a finished MP4: stock or generated visuals are
fetched, a voiceover is synthesised locally, captions/music/transitions are composed, and
Remotion renders the result. `[C]` (`README.md` §"What is this?", `package.json` description)

It is explicitly positioned against paid SaaS video tools: *"No paid plans. No watermarks. No
monthly limits."* `[C]` (`README.md`)

### 1.2 Mission statement (derived)

> Make broadcast-quality programmatic video production available to any developer or creator
> running on their own hardware, with zero mandatory API keys, zero per-video cost, and an
> agent-driveable control surface.

Evidence for the "agent-driveable" half of that mission is unusually strong: the repository
ships an MCP server `[E]` (`src/mcp-server.ts`, 59 `registerTool(` calls across
`src/adapters/mcp/*.ts`), a dedicated agentic pipeline `[E]` (`src/agentic/`, 13 pipeline
files + 68 operation files), agent instruction files for six different agent runtimes `[E]`
(`AGENT_EXECUTION_GUIDE.md`, `docs/AGENTS.md`, `.claude-plugin/`, `.codex/`, `.cursor/`,
`.agent/`), and an OpenClaw plugin manifest `[E]` (`openclaw.plugin.json`).

### 1.3 Objectives, ranked

1. **Keep the free/local path working.** The default path (`backend=agent`, no API keys) must
   never regress; it is the product's differentiator. `[C]` (`docs/AGENTS.md`)
2. **Never ship a bad video.** Two hard gates (pre-render X1–X6, post-render X7–X15, optional
   X16) must block output that fails signal checks. `[C]` (`docs/AGENTS.md`)
3. **One core, thin adapters.** HTTP portal, Electron, CLI and MCP must all route through
   `PipelineAppService`; no runtime may re-implement pipeline lifecycle. `[C]`
   (`docs/ARCHITECTURE.md`, `docs/ARCHITECTURE_REFACTOR_ROADMAP.md`)
4. **Stay installable.** `npm ci` + `pip install -r requirements.txt` on Node 18+ must remain
   the whole setup for the non-desktop path. `[C]` (`README.md`, `requirements.txt`)
5. **Stay auditable.** Typecheck, lint, tests, coverage floor and generated-doc freshness are
   enforced in CI. `[C]` (`.github/workflows/ci.yml`)

---

## 2. Existing functionality and current state

### 2.1 Scale (measured)

| Metric | Value | Evidence |
|---|---|---|
| Tracked files | 1,148 | `[E]` `git ls-files \| wc -l` |
| TypeScript/TSX lines | ~98,747 | `[E]` `wc -l` over `*.ts`/`*.tsx` |
| Python lines | ~19,491 | `[E]` `wc -l` over `*.py` |
| Test files (`*.test.ts`) | 155 (97 under `src/`) | `[E]` |
| Documentation files under `docs/` | 80 | `[E]` |
| Provider/plugin modules under `src/agentic/plugins/` | 33 | `[E]` |
| `TODO`/`FIXME`/`HACK` in `src/` + `remotion/` | **0** | `[E]` grep |
| Open issues/PRs | 10, all Dependabot dependency bumps | `[E]` GitHub API |

The zero-TODO result is notable: this is a maintained codebase with a documented backlog
(`docs/ROADMAP.md`) rather than an abandoned prototype.

### 2.2 Runtime surfaces

| Surface | Entry point | Status |
|---|---|---|
| HTTP API + web portal (Express) | `src/server.ts`, `src/app.ts`, `src/adapters/http/*` | 🟨 Implemented, unverified |
| CLI | `src/cli.ts`, `src/adapters/cli/*` | 🟨 Implemented, unverified |
| MCP server (Claude Desktop/Code, OpenClaw, Codex) | `src/mcp-server.ts`, `src/adapters/mcp/*` | 🟨 Implemented, unverified |
| Electron desktop | `electron/*`, `electron-builder.config.js` | 🟨 Implemented, unverified; Windows-targeted `[C]` |
| Agentic CLI (`npm run agentic`, `agentic:*`, `onetake`) | `bin/agentic-run.ts`, `src/adapters/cli/agentic-*.ts` | 🟨 Implemented, unverified |

### 2.3 Pipeline capabilities

| Capability | Where | Status |
|---|---|---|
| Script parsing, scene model, `[Visual:]` tags | `src/lib/script-parser.ts`, `input/scripts/` | 🟨 |
| Free stock media acquisition (Openverse, Wikimedia, Internet Archive) | `src/lib/free-media/*`, `src/lib/stock-sources/*` | 🟨 |
| Keyed stock media (Pexels, Pixabay) | `src/lib/*` + `.env.example` | 🟨 |
| Voice synthesis: Voicebox/Kokoro (default), Edge-TTS, XTTS, OpenAI-local, ElevenLabs, SiliconFlow | `src/speech/*` | 🟨 |
| Music with auto-ducking (bundled → local → ccMixter → IA → procedural) | `src/music-system/*` | 🟨 |
| Visual verification (Ollama `moondream`, Gemini Vision) | `src/lib/visual-fetcher/*`, `src/services/ai.service.ts` | 🟨 |
| Remotion composition + render (captions, transitions, colour grading, speed ramp, progress bar) | `remotion/*` (18 files), `src/render.ts` | 🟨 |
| Agentic plan → acquire → verify → approve → gate → render | `src/agentic/pipeline/*` | 🟨 |
| Quality gates X1–X16 | `src/agentic/pipeline/gate.ts` + `docs/AGENTS.md` | 🟨 |
| FFmpeg operation suite (trim, split, speed, crop, merge, audio, captions) | `src/agentic/operations/*` (68 files) | 🟨 |
| Multi-track timeline IR / director intelligence | `src/agentic/timeline/*`, `src/agentic/orchestrator/*` | 🟨 |
| Social publishing (upload-post, YouTube adapter) | `sub-modules/youtube-upload/`, `.env.example` | 🟧 Opt-in, dry-run oriented `[C]` |
| Local AI generation (ComfyUI, CogVideoX, AnimateDiff, Real-ESRGAN, rembg) | `sub-modules/free-video-gen-lab`, `src/adapters/cli/agentic-image.ts` | 🟧 Optional external installs `[C]` |
| Job persistence and resume | `src/infrastructure/persistence/job-store.ts` | 🟨 |
| Health, rate limiting, local-only guards, request context | `src/services/health.service.ts`, `src/middleware/*` | 🟨 |

### 2.4 Engineering controls already in place

- CI on push/PR to `main`: `npm ci` → `typecheck` → `eslint src/ remotion/` → `test:unit` →
  coverage floor (`MIN_LINE_COVERAGE: 77`) → `verify:mcp-doc`. `[E]` (`.github/workflows/ci.yml`)
- Additional workflows: CodeQL, dependency review, docs, desktop release, release, stale. `[E]`
- 155 test files using the Node built-in runner (`node:test` + `node:assert/strict`). `[C]`
- Generated-doc freshness check for `docs/MCP_TOOL_REFERENCE.md`. `[E]`
- `docs/TESTING.md` records a full-suite state of "~700+ run · ~0 fail · ~8 skipped". `[C]`

### 2.5 Current state summary

The project is **feature-complete for its v5.x scope and actively maintained**: latest commit
`2ad6d2d` (2026-12-08) fixes a form event listener in the web UI `[E]`. Work in the last ten
commits concentrates on the agentic pipeline, Termux support, image diversity and render
reliability `[E]` (`git log`).

The dominant risks are therefore **not missing features**; they are:

1. **Verification drift** — documentation states different test counts in different places.
2. **Dependency drift** — 10 untriaged Dependabot PRs including three major action bumps.
3. **Upstream drift** — this repository is a copy of an upstream project under a different
   owner (`package.json` still points at `itsPremkumar/Automated-Video-Generator`).
4. **Platform reach** — desktop builds are Windows-only; ffmpeg-dependent tests are reported
   flaky on low-RAM machines.

---

## 3. Missing features and functional requirements

Statuses below are the *gap analysis*; each becomes a requirement with acceptance criteria in §15.

| # | Requirement | Status | Evidence |
|---|---|---|---|
| M1 | OpenAPI/Swagger contract for the HTTP API | ⬜ Missing (🔵 planned) | `docs/ROADMAP.md` lists "API documentation with Swagger/OpenAPI"; `docs/API.md` is hand-written prose `[E]` |
| M2 | Single source of truth for test counts / health claims | ⬜ Missing | `docs/TESTING.md` says "487+ pass" and "~700+ run"; `docs/ROADMAP.md` says "947+ unit tests" `[E]` |
| M3 | macOS and Linux desktop builds | ⬜ Missing (🔵 planned) | `docs/ROADMAP.md`; `electron-builder.config.js` `[E]` |
| M4 | Visual timeline editor in the portal | ⬜ Missing (🔵 planned) | `docs/ROADMAP.md` |
| M5 | Template system for reusable video styles | ⬜ Missing (🔵 planned) | `docs/ROADMAP.md` |
| M6 | Custom subtitle styling (fonts/positions/animations) | 🟧 Partial | `remotion/caption-styles.tsx`, `src/agentic/operations/font-selection*` exist; roadmap still lists it `[E]` |
| M7 | Stable ffmpeg tests on 6 GB-RAM machines | 🟧 Partial | `docs/ROADMAP.md` marks "Stabilize ffmpeg-flaky tests" as Open `[C]` |
| M8 | Distributed/cloud render queue | ⬜ Missing (🔵 planned) | `docs/ROADMAP.md` v7 `[C]` |
| M9 | Upstream sync policy for the fork relationship | ⬜ Missing | No `UPSTREAM.md`, no sync workflow; remote is `ntallly85-bit/Videoai` while `package.json` points elsewhere `[E]` |
| M10 | Persistent engineering memory in-repo | ⬜ Missing (created by this task) | No `project-intelligence/` before this change `[E]` |
| M11 | Explicit provider capability/health registry in code | 🟧 Partial | Providers are resolved ad hoc across `src/lib/*`, `src/services/ai.service.ts`, `AI_GATEWAY_TYPE` env switch `[E]` |
| M12 | Structured cost/quota accounting for paid AI providers | ⬜ Missing | No usage ledger found; `ERROR_SANITIZE` exists but no spend tracking `[E]` |

### 3.1 Functional requirements derived from the above

- **FR-1 (M1):** The HTTP surface must be described by a machine-readable OpenAPI document
  generated from route definitions, published at a stable path, and validated in CI.
- **FR-2 (M2):** Exactly one machine-generated file reports suite size, pass/fail/skip and
  coverage; all docs reference it instead of quoting numbers by hand.
- **FR-3 (M9):** A documented, scripted upstream sync procedure exists, with a conflict policy
  and a record of divergence.
- **FR-4 (M11/M12):** Provider selection, capability declaration, health and spend are exposed
  through one module with unit tests, so adding a provider is a data change, not a code edit.
- **FR-5 (M7):** The test suite passes deterministically on a 6 GB RAM, 2-core runner.

---

## 4. Target architecture

### 4.1 Current shape (verified structure)

```
src/
  adapters/      http/ cli/ mcp/            <- entry points, thin
  application/   *-app.service.ts           <- orchestration (PipelineAppService)
  lib/           parsers, fetchers, verifiers <- domain logic
  agentic/       pipeline/ operations/ media/ timeline/ orchestrator/ plugins/
  infrastructure/persistence, filesystem    <- job store, local FS
  shared/        contracts, runtime, logging, http
  speech/        TTS backends + routes + python shims
  services/      ai, env, health, job, video
remotion/        18 React composition files
electron/        desktop shell
tests/           agentic/{ai,media,operations,pipeline,...}, manual
```

`[E]` directory listing; `[C]` `docs/ARCHITECTURE.md` describes the same layering and the rule
*"all runtime inputs → PipelineAppService → shared job orchestration → consistent output"*.

### 4.2 Target architecture (delta only)

The architecture is sound. The target is **not** a restructure; it is four additions that
close the gaps in §3 without violating the hexagonal rule:

```
src/
  adapters/http/openapi.ts            (new)  generated OpenAPI document + route metadata
  shared/providers/
    registry.ts                       (new)  ProviderRegistry: id, kind, classification,
                                            capabilities, credential_env, pricing, health
    router.ts                         (new)  ordered fallback + circuit breaker
    health.ts                         (new)  probe + breaker state
    accounting.ts                     (new)  token/cost ledger (local SQLite or JSONL)
  application/…                       (unchanged call sites; services consume the registry)
scripts/
  report-test-health.mjs              (new)  single source of truth for TEST_REPORT numbers
docs/
  UPSTREAM_SYNC.md                    (new)  fork/upstream policy
```

**Non-negotiable architectural invariants**

1. Adapters stay thin: no adapter may call a provider, ffmpeg, or Remotion directly.
2. `src/lib/` and `src/agentic/` stay runtime-agnostic (no Express, no Electron imports).
3. Every new provider is data + one adapter function, never a copy-paste of pipeline logic.
4. Python is only used for speech/TTS and stays behind `src/speech/` shims.

### 4.3 Why this target (and not alternatives)

| Alternative | Rejected because |
|---|---|
| Monorepo split (core / portal / desktop / mcp) | `docs/ARCHITECTURE_REFACTOR_ROADMAP.md` explicitly rejects a repo split in favour of "one repo, one shared core, many thin adapters"; splitting now would multiply the drift risk it was written to remove `[C]` |
| Rewriting the pipeline in Python | ~98.7k lines of TypeScript, Remotion is React-only, and the renderer is the product's core competency `[E]` |
| Adopting a workflow engine (Temporal, etc.) | Adds a server dependency to a product whose promise is `npm ci && npm run dev`; job persistence already exists in `src/infrastructure/persistence/job-store.ts` `[I]` |
| Building a provider SDK/gateway dependency | The repository already ships an `AI_GATEWAY_TYPE` switch covering 10 gateways; the gap is *structure*, not *reach* `[E]` (`.env.example`) |

---

## 5. Development strategy

**Strategy: harden and consolidate, do not expand scope.**

The product already has more features than it can verify. The highest-value work is making
what exists provable and cheap to maintain:

1. **Establish a verification baseline first** (Phase 0). Without `npm ci` and one green run of
   `typecheck + lint + test:unit`, every later change is guesswork.
2. **Fix truth, not features.** Documentation and generated artifacts must agree with code
   (M2, M1). A user who reads "947 tests" and sees 700 loses trust in everything else.
3. **Reduce dependency risk** before adding dependencies (M9 + Dependabot triage).
4. **Consolidate provider handling** (M11/M12) because it is the one place where the codebase
   repeats itself across runtimes — the exact drift class the refactor roadmap warns about.
5. **Only then** pick from the roadmap's v5.5–v6.0 list, ordered by user value per unit risk.

**Explicitly out of scope until v6.0:** cloud render queue, marketplace, mobile companion,
talking-head/avatar mode, AI-generated B-roll as a default path.

---

## 6. Autonomous decision-making rules

These rules govern every future change made under this specification.

### 6.1 Authority ladder

| Change class | Authority |
|---|---|
| Docs, comments, generated reports | Act autonomously |
| New tests, test fixtures | Act autonomously |
| Bug fix inside one module with a failing test that proves it | Act autonomously |
| Refactor touching >5 files or a public contract | Plan, then execute; record in `DECISION_LOG.md` |
| Dependency addition/upgrade | Requires justification in `DECISION_LOG.md` + §10 checklist |
| Provider/pricing/model change | Requires evidence of the provider's published terms |
| Anything that spends money, publishes content, or touches credentials | **Requires explicit user approval** |
| Force-push, history rewrite, branch deletion, merge to `main` | **Requires explicit user approval** |

### 6.2 Priority function

For two candidate tasks A and B, prefer A when:

```
priority(A) > priority(B)
where priority = (user_impact × certainty_of_fix) / (blast_radius × verification_cost)
```

Tie-breakers, in order: (1) it unblocks other work, (2) it reduces a security risk,
(3) it deletes code rather than adds it, (4) it is reversible.

### 6.3 Standing prohibitions

- Never disable a quality gate (`gate.ts` X1–X16), a CI check, or a security middleware to
  make a test pass.
- Never lower `MIN_LINE_COVERAGE` to land a change.
- Never present an unverified claim as verified; use the status markers from §0.
- Never add a paid provider as a silent fallback.
- Never commit `.env`, keys, or rendered media into git.

---

## 7. Implementation phases and priorities

| Phase | Goal | Exit criterion | Priority |
|---|---|---|---|
| **P0 — Verification baseline** | Reproduce a green build | `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test:unit` all exit 0 on a clean clone | 🔴 Blocking |
| **P1 — Truth and hygiene** | Docs/artifacts match code; dependency backlog triaged | M2 + M1 done; all 10 Dependabot PRs merged or closed with a reason | 🔴 High |
| **P2 — Provider consolidation** | One registry/router/health/accounting module used by all runtimes | FR-4 met; unit tests for registry/router/breaker/accounting | 🟡 Medium-High |
| **P3 — Reliability** | Deterministic tests on modest hardware | FR-5 met; no flaky-skip on 2-core/6 GB | 🟡 Medium |
| **P4 — Reach** | Platform parity | M3 (macOS/Linux desktop) or documented decision not to | 🟢 Medium-Low |
| **P5 — Roadmap features** | v5.5–v6.0 items | M4/M5/M6 shipped behind flags | 🟢 Low |

Each phase is gated: **do not start Pn+1 while Pn's exit criterion is unmet**, unless the user
explicitly reprioritises.

---

## 8. API and provider management strategy

### 8.1 Current provider inventory (from `.env.example`, verified)

**Media (visuals)**
| Provider | Auth | Classification | Notes |
|---|---|---|---|
| Openverse | none | FREE | Default fallback; `OPENVERSE_ENABLED=true` |
| Wikimedia Commons | none | FREE | Network-dependent tests skip when unreachable `[C]` |
| Internet Archive | none | FREE | Public domain |
| Pexels | `PEXELS_API_KEY` | FREE_WITH_KEY | Primary quality source |
| Pixabay | `PIXABAY_API_KEY` | FREE_WITH_KEY | Images/video only — **no audio endpoint (403)** `[C]` |
| Local `input/visuals/` | none | LOCAL | Always available |

**Audio**
| Provider | Auth | Classification | Notes |
|---|---|---|---|
| Bundled MP3 pack | none | LOCAL | 5 ambient tracks, offline `[C]` |
| `input/bgm/` | none | LOCAL | User-supplied |
| ccMixter | none | FREE | CC-licensed music |
| Internet Archive | none | FREE | Public domain |
| Procedural (ffmpeg) | none | LOCAL | Always works |

**Speech**
| Provider | Auth | Classification | Notes |
|---|---|---|---|
| Voicebox / Kokoro (default) | none | LOCAL | In-repo `src/speech/` + `venv/` |
| Edge-TTS | none | FREE | Python dependency `edge-tts` |
| XTTS | local HTTP | LOCAL | `XTTS_API_URL` |
| OpenAI-compatible local (Kokoro-FastAPI) | optional | LOCAL | `OPENAI_LOCAL_TTS_URL` |
| ElevenLabs | `ELEVENLABS_API_KEY` | PAID | Optional |
| SiliconFlow | `SILICONFLOW_API_KEY` | PAID | Optional |

**Vision / LLM**
| Provider | Auth | Classification | Notes |
|---|---|---|---|
| Ollama (`moondream`) | none | LOCAL | Default `AI_PROVIDER=ollama` |
| Gemini | `GEMINI_API_KEY` | FREE_WITH_QUOTA | `gemini-2.5-flash` default |
| OpenRouter | `OPENROUTER_API_KEY` | FREE_WITH_KEY / PAID | Depends on chosen model |
| AI gateway (`AI_GATEWAY_TYPE`) | `AI_GATEWAY_API_KEY` | varies | cloudflare, litellm, oneapi, modelscope, aihubmix, aimlapi, evolink, groq, pollinations |

Full detail with env-var names and code touchpoints: `project-intelligence/API_PROVIDER_REGISTRY.md`.

### 8.2 Strategy

1. **Local-first ordering is a product invariant.** For any capability, resolve in this order:
   `LOCAL → FREE → FREE_WITH_KEY → FREE_WITH_QUOTA → PAID`, and never promote a request to a
   paid provider without an explicit env opt-in (mirroring `UPLOAD_POST_ENABLED=false`,
   `ALLOW_UNSAFE_MCP_TOOLS=0` conventions already in `.env.example`).
2. **Classification must be data, not branches.** `AI_GATEWAY_TYPE` is a string switch today
   `[E]`; it becomes a registry entry with `classification`, `base_url`, `credential_env`,
   `model`, `pricing`, `capabilities`.
3. **No silent spend.** Any `PAID` provider requires (a) its key present, and (b) an explicit
   enable flag. Absence of a key must degrade, never crash.
4. **Capability negotiation.** A scene requesting captions/vision/music declares the
   capability; the router picks the cheapest provider that satisfies it.
5. **Health and fallback.** Mirror the proven pattern: consecutive-failure circuit breaker,
   cooldown, half-open trial, ordered fallback, and a per-request attempt log surfaced in
   output metadata.
6. **Accounting.** Record `provider, model, prompt_tokens, completion_tokens, cost_usd,
   latency_ms, status` per call to a local ledger; expose totals through the health/portal
   surface. No external telemetry.
7. **Quota awareness.** `FREE_WITH_QUOTA` providers (Gemini) get a local counter and a
   documented daily ceiling; exceeding it degrades to LOCAL.

---

## 9. Free, open-source, and local tool preferences

| Need | Preferred (already used) | Acceptable alternative | Avoid |
|---|---|---|---|
| Rendering | Remotion 4 (in-repo) `[E]` | ffmpeg filtergraphs for non-React output | Cloud render SaaS |
| TTS | Voicebox/Kokoro local `[E]` | Edge-TTS (free, network) | Paid TTS as default |
| Vision verify | Ollama `moondream` local `[E]` | Gemini free tier | Paid vision as default |
| Media | Openverse / Wikimedia / IA `[E]` | Pexels/Pixabay free keys | Scraping arbitrary sites |
| Music | Bundled + ccMixter + procedural `[E]` | Local library | Copyrighted catalogues |
| Test runner | `node:test` built-in `[E]` | — | Adding Jest/Vitest for parity |
| Bundler/runtime | `tsx` `[E]` | `tsc` only | Adding a second toolchain |
| Storage | Local filesystem + job store `[E]` | SQLite | Managed DB service |
| Containers | Dockerfile + compose (present) `[E]` | — | Kubernetes as a requirement |

**Rule:** a new dependency must remove more code than it adds, or unlock a capability that
cannot be built in-repo in under a day. Justification goes in `DECISION_LOG.md`.

---

## 10. Dependency and resource management

### 10.1 Dependency policy

1. `npm ci` from the committed `package-lock.json` is the only supported install path in CI.
2. Runtime dependencies stay small: today 15 direct runtime deps, dominated by `@remotion/*`
   and React `[E]`. Do not add a second HTTP framework, a second test runner, or a state
   manager.
3. Python surface stays at `edge-tts` + `yt-dlp` unless a speech feature requires more `[E]`.
4. Every upgrade lands with `typecheck` + `lint` + `test:unit` green, in its own commit.
5. Major upgrades (Node, Electron, React, Remotion, TypeScript) get a dedicated branch and a
   `DECISION_LOG.md` entry.

### 10.2 Resource profile (design constraints)

| Resource | Constraint | Evidence |
|---|---|---|
| RAM | Must work on 6 GB machines; AI jobs are serialised by design | `README.md` "AI Job Queue — runs one AI job at a time (6GB RAM safe)" `[C]`; `docs/ROADMAP.md` flaky-test item `[C]` |
| CPU | Render is the hot path; GPU is optional acceleration | `Dockerfile.gpu`, `--gpu` flag `[E]` |
| Disk | Media downloads capped at 150 MB per file | `MAX_DOWNLOAD_BYTES=157286400` `[E]` |
| Network | Free sources must be optional; offline path must exist | bundled media pack, procedural music `[C]` |
| Time | Fetch phase has soft deadlines and an outer timebox | `ACQUIRE_*` vars `[E]` |
| Concurrency | `MAX_CONCURRENT_JOBS=1` default | `.env.example` `[E]` |

Detailed budget: `project-intelligence/RESOURCE_PROFILE.md`.

---

## 11. Security and privacy requirements

### 11.1 Already present (verified in configuration/code)

- `ERROR_SANITIZE=true` — strip keys/tokens from logs `[E]` (`.env.example`)
- `ALLOW_UNSAFE_MCP_TOOLS=0` — destructive MCP tools off by default `[E]`
- `ALLOW_UNSAFE_REMOTE_ADMIN=0` — admin routes local-only by default `[E]`
- `src/middleware/local-only.ts`, `src/middleware/rate-limit.ts`, `src/middleware/request-context.ts` `[E]`
- `src/lib/path-safety.ts` — path traversal defence for `input/visuals/` `[E]`
- `TRUST_PROXY=0` — no implicit trust of forwarded headers `[E]`
- CodeQL + dependency review workflows `[E]`
- `npm audit --omit=dev` reported as 0 vulnerabilities `[C]` (`docs/IMPROVEMENT_ASSESSMENT.md`)

### 11.2 Requirements

- **SEC-1** No credential may be logged, returned by an API, or written to `output/`.
  `ERROR_SANITIZE` must be on by default and tested with a table of key-shaped strings.
- **SEC-2** Every filesystem write path must pass through `path-safety.ts`; add a test that
  asserts `..` traversal is rejected for each new endpoint.
- **SEC-3** Admin/unsafe routes stay local-only and off by default; enabling them requires an
  explicit env var **and** a documented warning.
- **SEC-4** MCP tools that delete or overwrite files stay behind `ALLOW_UNSAFE_MCP_TOOLS`.
- **SEC-5** Downloaded media is untrusted: enforce size cap, content-type allowlist, and
  ffprobe validation before use.
- **SEC-6** Publishing actions (`--post`, uploads) are opt-in, dry-run by default, and never
  triggered by an agent without explicit user confirmation.
- **SEC-7** No telemetry that transmits user scripts, media, or paths off-device. The only
  outbound calls are the providers the user configured.
- **SEC-8** Dependency advisories are triaged within one release cycle; `npm audit` stays at
  zero high/critical.

Full policy: `project-intelligence/SECURITY_POLICY.md`.

---

## 12. Testing and quality standards

### 12.1 Required gates for any change

```
npm run typecheck     # must exit 0
npm run lint          # zero errors (warnings tolerated, as CI does)
npm run test:unit     # zero failures; skips must be network-conditional, never silent
coverage              # line coverage >= MIN_LINE_COVERAGE (77)
npm run verify:mcp-doc# generated MCP reference must match source
```

### 12.2 Standards

- New behaviour ships with a test in the same directory (`*.test.ts` beside the module) or in
  `tests/agentic/<area>/`.
- Tests use `node:test` + `node:assert/strict`; no new test framework.
- Network-dependent tests must skip on unreachable hosts, and the skip must be visible in the
  log (existing convention, `docs/TESTING.md` §6).
- Tests must not require API keys; anything that would call a paid provider is faked at the
  HTTP boundary or skipped with a reason.
- Bug fixes follow the repository's proven pattern (`docs/AVS_BUG_HUNT_REPORT.md`): reproduce →
  fix → re-verify with a real artefact (ffprobe/vision), not only a unit assertion.
- A test that only asserts a mock was called is not accepted as evidence that the feature works.

### 12.3 Honest reporting

`project-intelligence/TEST_REPORT.md` is the only place numbers are recorded, and it states
*how* they were obtained. In this session: **not executed** (⛔), because installing
dependencies was outside the task boundary.

---

## 13. Git and repository management rules

1. Work on a topic branch; `main` is protected by convention and by CI.
2. One logical change per commit; imperative subject, ≤72 chars; body explains *why*.
3. Never force-push a shared branch; never rewrite `main`.
4. Never commit: `.env`, credentials, `output/`, `workspace/`, `node_modules/`,
   `agentic-pipeline/workspaces/`, rendered media.
5. Preserve user modifications; inspect `git status` before and after every batch.
6. Pull requests: link the issue/requirement, state the verification evidence, keep the
   description matching the final diff.
7. Dependabot PRs are merged one at a time, each with a green CI run; majors get a manual
   read of the changelog first.
8. Tags/releases follow SemVer and the existing `release.yml` flow; do not hand-craft releases.
9. **This task:** no commit, no push, no branch changes were made. `git status` remains as the
   user left it plus the new documentation files.

---

## 14. Performance and reliability requirements

| Requirement | Target | Measurement |
|---|---|---|
| Cold install → first video | ≤ 15 min on a 4-core/8 GB machine with network | Timed run of README quick start |
| Portal response (non-render routes) | p95 < 300 ms | `src/middleware/request-context.ts` timings |
| Render success rate | ≥ 98% on the reference machine | `output/*/` run log |
| Render determinism | Same input ⇒ same scene plan | Plan hashes across runs |
| Failure containment | A failing provider/media source never aborts the job; it degrades | Fallback ladder tests |
| Resume | Interrupted render resumes without re-fetching completed scenes | `--resume` run |
| Memory ceiling | Peak RSS < 2 GB during a 60 s portrait render | Sampled during render |
| Watchdog | Global pipeline watchdog aborts stuck jobs | `docs/ROADMAP.md` "30-min global pipeline watchdog" `[C]` |

Reliability rules: every external call has a timeout; every download has a size cap; every
long operation is cancellable; no unbounded retry loop.

---

## 15. Feature acceptance criteria

A change is **complete** only when all applicable rows are true.

| # | Criterion | How it is proven |
|---|---|---|
| AC-1 | Implementation exists and is wired into every affected runtime | Code path traced from `src/adapters/{http,cli,mcp}` to the module |
| AC-2 | Inputs validated at the boundary (zod schema or explicit guard) | Test with malformed input returns a typed error |
| AC-3 | Errors handled; failure degrades rather than crashes | Test forces the failure |
| AC-4 | Unit tests added and passing | `npm run test:unit` |
| AC-5 | Typecheck and lint clean | `npm run typecheck`, `npm run lint` |
| AC-6 | Coverage floor maintained | CI coverage step |
| AC-7 | Behaviour documented where a user would look (`docs/`, `README.md`) | Doc diff in the same PR |
| AC-8 | No secret in logs/output; no new external transmission without opt-in | SEC-1..SEC-7 review |
| AC-9 | Backwards compatible, or a migration note exists | Changelog entry |
| AC-10 | Limitations stated honestly | `KNOWN_ISSUES.md` / PR description |

For **video-affecting** changes, add:

| # | Criterion | How it is proven |
|---|---|---|
| AC-11 | A real MP4 is rendered end to end | `npm run agentic -- --topic ...` |
| AC-12 | Output passes the gates (X1–X15) | Gate output in the run log |
| AC-13 | ffprobe confirms resolution, duration, audio presence, codec | `ffprobe -show_streams` |
| AC-14 | Visual sanity confirmed (frame extraction or vision check) | `scripts/verify-visual.ts` |

---

## 16. Continuous improvement strategy

1. **Every batch ends with an update** to `CURRENT_STATE.md`, `TEST_REPORT.md` and
   `NEXT_ACTIONS.md`. Documentation that disagrees with code is a defect.
2. **Re-rank after each batch** using §6.2; the top item in `NEXT_ACTIONS.md` is always the
   next thing done, unless new evidence outranks it.
3. **Quarterly dependency review**: `npm outdated`, `npm audit`, Python pins, base images.
4. **Quarterly documentation audit**: every claim with a number must be regenerated, not
   hand-typed (FR-2).
5. **Post-incident learning**: a user-reported broken video gets an entry in `KNOWN_ISSUES.md`
   with the reproduction, and a regression test before the fix.
6. **Debt budget**: at most 20% of effort on new features while any P0/P1 item is open.

---

## 17. Final product completion criteria

The product is "done" for v6.0 when **all** of the following hold:

1. ✅ A clean clone reaches a green `typecheck + lint + test:unit + coverage` run in CI on
   Node 22, reproducibly, from a cold cache. *(currently 🟨 — claimed, not reproduced here)*
2. ✅ Every number in the documentation is generated by `scripts/report-test-health.mjs`.
3. ✅ The HTTP API has a published OpenAPI document that CI validates against the routes.
4. ✅ Providers are declared in one registry; adding a provider requires no pipeline edits.
5. ✅ Paid providers cannot be reached without an explicit opt-in, proven by a test.
6. ✅ The default keyless path renders a portrait and a landscape video that pass X1–X15 on a
   6 GB machine.
7. ✅ macOS and Linux desktop builds exist, or a recorded decision explains why not.
8. ✅ `npm audit --omit=dev` and `pip audit` report no high/critical findings.
9. ✅ The upstream relationship is documented and a sync has been performed at least once
   without conflict.
10. ✅ `project-intelligence/` reflects the shipped state, with no stale claims.

Until then, the project is **maintained and hardened**, not "finished" — which is the correct
state for a product of this maturity.

---

## Appendix A — Evidence log (commands run for this document)

| Check | Command | Result |
|---|---|---|
| Tracked files | `git ls-files \| wc -l` | 1,148 |
| Branch | `git branch --show-current` | `main` |
| HEAD | `git log -1 --oneline` | `2ad6d2d Remove redundant render button click fallback` |
| TS/TSX lines | `git ls-files '*.ts' '*.tsx' \| xargs wc -l` | 98,747 |
| Python lines | `git ls-files '*.py' \| xargs wc -l` | 19,491 |
| Test files | `git ls-files '*.test.ts' \| wc -l` | 155 |
| TODOs | `grep -rIn -E '\b(TODO\|FIXME\|HACK)\b' src remotion \| wc -l` | 0 |
| MCP tools | `grep -rhoE 'registerTool\(' src/adapters/mcp/*.ts \| wc -l` | 59 |
| Docs | `ls docs \| wc -l` | 80 |
| Plugins | `git ls-files 'src/agentic/plugins/*' \| wc -l` | 33 |
| Open PRs | GitHub API `/issues?state=open` | 10 (all Dependabot) |
| `node_modules` | `ls -d node_modules` | absent (no install performed) |

## Appendix B — Uncertainty register

| ID | Uncertainty | Why it cannot be resolved here | What would resolve it |
|---|---|---|---|
| U1 | Actual test/coverage status of `main` | Dependencies not installed (task boundary) | `npm ci && npm run test:unit` |
| U2 | Whether the 10 Dependabot PRs pass CI | Not checked out/run | `gh pr checks` per PR |
| U3 | Whether real renders work on this machine (ffmpeg, GPU, fonts) | No render executed | `npm run agentic -- --topic ...` |
| U4 | Upstream divergence from `itsPremkumar/Automated-Video-Generator` | No upstream remote configured | Add upstream remote, `git log --left-right` |
| U5 | Which of `docs/TESTING.md` vs `docs/ROADMAP.md` test counts is current | Both are hand-written `[E]` | Generate the number from a real run |
| U6 | Whether Electron builds are reproducible outside Windows | No desktop build attempted | `npm run electron:pack` on the target OS |
| U7 | Python speech stack health (Kokoro/Voicebox venv) | `venv/` state unknown, no install | `npm run verify:termux` / speech smoke test |

## Appendix C — Recommended implementation order

1. **P0** `npm ci` → `typecheck` → `lint` → `test:unit` → coverage. Record in `TEST_REPORT.md`.
2. **P1** Add `scripts/report-test-health.mjs`; regenerate every number in `README.md`,
   `docs/TESTING.md`, `docs/ROADMAP.md`, `docs/IMPROVEMENT_ASSESSMENT.md`.
3. **P1** Triage the 10 Dependabot PRs, one commit each, CI green.
4. **P1** Write `docs/UPSTREAM_SYNC.md`; configure the upstream remote; document divergence.
5. **P2** Introduce `src/shared/providers/{registry,router,health,accounting}.ts` with tests;
   migrate one call site (vision verification) as the pilot.
6. **P2** Add OpenAPI generation for `src/adapters/http/api-routes.ts`; validate in CI.
7. **P3** Stabilise ffmpeg-dependent tests on 2-core/6 GB.
8. **P4+** Roadmap features (M3–M6) behind flags.

---

*End of specification. This document is derived from the repository at commit `2ad6d2d`; it
must be revised whenever the code contradicts it.*
