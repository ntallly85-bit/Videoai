# CURRENT_STATE

**Snapshot date:** 2026-12-08 · **Branch:** `main` · **HEAD:** `2ad6d2d` "Remove redundant
render button click fallback"

**Snapshot method:** static inspection of the clone. No dependencies installed, no tests run,
no render executed (see `TEST_REPORT.md` for why and how to fix that).

---

## 1. One-line state

> A mature, actively maintained, feature-complete v5.x video-generation platform whose
> engineering risk has shifted from *features* to *verification, dependency drift and
> documentation accuracy*.

## 2. Scorecard

| Dimension | Rating | Evidence |
|---|---|---|
| Feature breadth | Strong | 5 runtime surfaces, 59 MCP tools, 33 media plugins, 68 files under `src/agentic/operations/` `[E]` |
| Code organisation | Strong | Hexagonal layering, single pipeline service, 0 TODOs in `src/` `[E]` |
| Test presence | Strong | 155 `*.test.ts`, coverage gate at 77 in CI `[E]` |
| Test *verification* | **Unknown** | Not executed in this session ⛔ |
| Documentation volume | Very strong | 80 docs, 36 KB agent guide, generated MCP reference `[E]` |
| Documentation *accuracy* | **Weak** | Conflicting test counts across docs `[E]` |
| Dependency hygiene | Medium | 10 open Dependabot PRs, incl. 3 major action bumps `[E]` |
| Security posture | Good | Local-only defaults, sanitisation flag, path safety, CodeQL `[E]` |
| Release/versioning | Medium | `package.json` 5.0.0 vs roadmap v5.5–v6.0 targets `[E]` |
| Upstream clarity | **Weak** | `package.json` points at `itsPremkumar/...`; remote is `ntallly85-bit/Videoai` `[E]` |

## 3. What is implemented (code exists)

### 3.1 Verified by direct observation (file/count level) ✅

- Four runtime entry points exist and are wired to shared application services.
- Agentic pipeline modules exist: `plan`, `acquire`, `verify`, `gate`, `gateway`.
- Quality gate module `src/agentic/pipeline/gate.ts` exists; `docs/AGENTS.md` documents X1–X16.
- 59 MCP tool registrations across `src/adapters/mcp/*.ts`.
- 33 media plugin files; 68 files under `src/agentic/operations/`.
- 18 Remotion composition files.
- Middleware for rate limiting, local-only access, request context, error handling.
- Path-safety module `src/lib/path-safety.ts`.
- CI workflow with typecheck → lint → tests → coverage (floor 77) → MCP doc freshness.
- CodeQL and dependency-review workflows.
- Docker + Docker GPU + docker-compose files; Electron builder config; Windows launchers.

### 3.2 Implemented but unverified in this session 🟨

Everything that requires execution:

- `npm run typecheck`, `npm run lint`, `npm run test:unit`, coverage.
- Real video render (portrait / landscape / square).
- Speech backends (Voicebox/Kokoro/Edge-TTS/XTTS).
- Vision verification against Ollama or Gemini.
- Portal UI flows and Electron app.
- Social publishing (`--post`, upload-post, YouTube adapter).
- Docker image build.

### 3.3 Partially implemented 🟧

| Area | What is partial | Evidence |
|---|---|---|
| Subtitle styling | Components exist (`remotion/caption-styles.tsx`) but the roadmap still lists "custom subtitle styling" as pending | `docs/ROADMAP.md` |
| Test stability on small machines | Roadmap item "Stabilize ffmpeg-flaky tests on 6 GB-RAM boxes" is Open | `docs/ROADMAP.md` |
| Provider management | Provider choice is spread across `AI_PROVIDER`, `TTS_PROVIDER`, `AI_GATEWAY_TYPE` and per-module fallbacks; no single registry | `.env.example`, `src/services/ai.service.ts` |
| Social upload | YouTube adapter present; Instagram/TikTok listed as a good-first issue | `sub-modules/youtube-upload/`, `docs/GOOD_FIRST_ISSUES.md` |
| Local generative AI | ComfyUI/CogVideoX/AnimateDiff/Real-ESRGAN/rembg supported but require manual external installs | `README.md` quick start step 5 |

### 3.4 Missing ⬜ / planned 🔵

- OpenAPI/Swagger contract (planned).
- Single generated source of truth for test metrics.
- macOS/Linux desktop builds (planned).
- Visual timeline editor (planned v6–v7).
- Template system (planned).
- Cloud/distributed render queue (planned v7+).
- Structured cost/quota accounting for paid AI providers.
- In-repo engineering memory (this directory — created now).
- Upstream sync policy.

## 4. Blockers

| ID | Blocker | Impact | Resolution |
|---|---|---|---|
| B1 | No `node_modules`; dependencies not installed (task boundary) | Cannot verify any runtime claim | `npm ci` (Node 22) |
| B2 | Python speech stack state unknown (`venv/` not inspected) | Cannot verify TTS | `pip install -r requirements.txt` + speech smoke test |
| B3 | No upstream remote configured | Cannot measure divergence from the original project | Add upstream remote; compare `main` |
| B4 | ffmpeg/GPU availability on this host unknown | Render E2E cannot be attempted | `ffmpeg -version`; `npm run doctor` |

## 5. Facts that matter for planning

1. The last ten commits are all product fixes (UI event handlers, Termux pipeline, Remotion
   shim, image diversity, timeline IR). There is **no in-progress refactor** to avoid
   colliding with. `[E]`
2. The repository already tried the "one core, many adapters" refactor and completed it;
   `docs/ARCHITECTURE_REFACTOR_ROADMAP.md` states it is implemented. `[C]`
3. The only open PRs are Dependabot; there is no human feature work queued. `[E]`
4. Documentation numbers are inconsistent (487+ / ~700+ / 947+). `[E]`
5. MCP tool count in code is 59; `docs/IMPROVEMENT_ASSESSMENT.md` says 60. `[E]`

## 6. What a new contributor should do first

```bash
npm ci
npm run typecheck
npm run lint
npm run test:unit
npm run doctor          # environment diagnostics shipped with the repo
```

Then read `docs/AGENTS.md` (conventions) and `docs/ARCHITECTURE.md` (layers) before editing.

## Update 2026-12-08 — first end-to-end production render

- Full suite green: 608 tests, 596 pass, 0 fail, 12 skipped (network/PowerShell gated).
- `npm run doctor` → 7/7 healthy (ffmpeg 7.1.5, ffprobe, RAM, disk, network, offline pack
  `6 videos / 4 images`, edge-tts 7.4.2).
- Real render produced: `job_1796739638311` — 19.02 s, 720×1280, H.264 + AAC 44.1 kHz mono,
  2.1 MB, with 15 deliverables (9:16 / 16:9 / 1:1, SRT/VTT, thumbnail, metadata, publish manifest).
- Ten environment/version defects were found by running the pipeline and fixed; each has a
  regression test. See `EXECUTION_PROGRESS.md` and `DECISION_LOG.md` D-010/D-011.
- Remaining product gap: partial visual failure still blocks a job (K-06).

## Update 2026-12-08 — P2-3 landed

- Partial-visual backfill implemented and verified: `job_1796740562159` (16.9 s, 1280x720, H.264 +
  AAC) rendered with 1 of 3 scenes served from the bundled pack; checks X7–X15 pass.
- CI on `openhands/videoai-production-hardening`: **CI ✅ · CodeQL ✅**. `Dependency Review` fails
  because the repository has the dependency graph disabled (K-09, owner action).
- Test suite: 614 tests, 602 pass, 0 fail, 12 skipped.

## Update 2026-12-08 — P0-6 / P3-1 / P5-1

- **Test harness corrected**: `test:unit` had been skipping `tests/agentic/**` (D-013). The real
  suite is **1001 tests, 988 pass, 0 fail, 13 skipped**. Six failures it had been hiding are fixed
  (bundled music missing, Windows-only ffmpeg/encoder assumptions, shared-temp race).
- **Render E2E is now a CI gate** (`render-e2e` job): bundled-pack render + FL-layout audio guard.
- **Profiling recorded**: 1/3/5-scene offline renders = 5.57 s / 12.95 s / 20.62 s (≈4.1 s per
  4 s scene at 720x1280 on 4 vCPU) — see `RESOURCE_PROFILE.md`.
- **Release metadata**: `CHANGELOG.md` added, version 5.1.0 synced to plugin/skills/lock.

## Update 2026-12-08 — audio path (5.1.1)

A real job run with the network cut exposed four audio defects that the logs had
been hiding behind warnings:

- trim and loop used `-c copy` into a different container → the stages were
  skipped every run;
- a bed shorter than the video was never looped → silent tail;
- the offline fallback never asked for music at all;
- the generated beds were a single bare sine.

All four are fixed and covered by tests. Suite: **1015 tests, 1002 pass, 0 fail,
13 skipped**. Music processing verified end-to-end: a 60 s bed under a 75 s video
now produces exactly 75.00 s of audio.
