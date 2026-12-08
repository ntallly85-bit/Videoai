# KNOWN_ISSUES

Evidence-based issue register. Severity: **P0** blocks users, **P1** high, **P2** medium,
**P3** low. "Verified" means I observed it in the repository; "reported" means the project's own
docs state it.

---

## KI-01 · P0 · Verification status unknown
**Symptom:** nobody can currently state whether `main` is green.
**Evidence:** no `node_modules`; no run executed this session. `docs/TESTING.md` and
`docs/ROADMAP.md` disagree about suite size (487+ / ~700 / 947+) `[E]`.
**Impact:** every other quality claim is unbacked.
**Fix:** roadmap P0 (install, run, record in `TEST_REPORT.md`).

## KI-02 · P1 · Documentation contradicts itself on test metrics
**Symptom:** four different suite sizes across four documents.
**Evidence:** `docs/TESTING.md` (487+, ~700+), `docs/ROADMAP.md` (947+),
`docs/IMPROVEMENT_ASSESSMENT.md` (487+ across 75 files) vs 155 test files on disk `[E]`.
**Impact:** erodes trust; makes regression detection impossible.
**Fix:** P1-1 generated metrics; P1-2 replace prose numbers.

## KI-03 · P1 · Ten untriaged Dependabot PRs, three of them major
**Symptom:** dependency backlog, including breaking majors.
**Evidence:** GitHub API — PRs #1–#10, all `chore(deps)`; `actions/checkout` 4→7,
`actions/setup-node` 4→7, `docker/build-push-action` 6→7, `sharp` 0.34→0.35,
`@eslint/js` 9→10, `@remotion/cli` 4.0.504→4.0.548 `[E]`.
**Impact:** security patches are not landing; majors get harder over time.
**Fix:** P1-3, one at a time with green CI.

## KI-04 · P1 · Upstream relationship undocumented
**Symptom:** package metadata points at `itsPremkumar/Automated-Video-Generator`; the remote is
`ntallly85-bit/Videoai` `[E]`. Divergence is unmeasured.
**Impact:** merging upstream fixes will conflict unpredictably; licence/attribution obligations
are implicit.
**Fix:** P1-4 (`docs/UPSTREAM_SYNC.md` + `upstream` remote + divergence report).

## KI-05 · P2 · ffmpeg-dependent tests reported flaky on low-RAM machines
**Symptom:** tests fail non-deterministically on 6 GB boxes.
**Evidence:** `docs/ROADMAP.md` lists it as Open `[C]`.
**Impact:** flaky tests train contributors to ignore failures — the worst possible outcome for
a test suite.
**Fix:** P3-1/P3-2; reproduce with logs before changing anything.

## KI-06 · P2 · Provider logic is duplicated across modules
**Symptom:** provider choice is spread across `AI_PROVIDER`, `TTS_PROVIDER`, `AI_GATEWAY_TYPE`
plus per-module fallback ladders `[E]`.
**Impact:** adding a provider requires edits in several places → logic drift (the exact risk
`docs/ARCHITECTURE_REFACTOR_ROADMAP.md` warns about).
**Fix:** P2 (registry/router/health/accounting).

## KI-07 · P2 · No machine-readable API contract
**Symptom:** `docs/API.md` is hand-written; no OpenAPI document.
**Evidence:** `docs/API.md` (357 lines, prose); `docs/ROADMAP.md` lists Swagger as pending `[E]`.
**Impact:** third-party clients and the portal can silently diverge from the server.
**Fix:** P5-3 / M1.

## KI-08 · P2 · MCP tool count drift (59 vs 60)
**Symptom:** `docs/IMPROVEMENT_ASSESSMENT.md` claims 60 tools; `grep -c 'registerTool('` in
`src/adapters/mcp/*.ts` returns 59 `[E]`.
**Impact:** small, but it is exactly the kind of claim that should be generated.
**Fix:** regenerate from `docs/MCP_TOOL_REFERENCE.md` (already produced by `gen-mcp-doc.mjs`).

## KI-09 · P2 · Paid providers lack usage/cost accounting
**Symptom:** no ledger for tokens or spend on Gemini/OpenRouter/ElevenLabs/SiliconFlow.
**Evidence:** no accounting module found in `src/` `[E]`.
**Impact:** a self-hosted user cannot see what a batch run costs.
**Fix:** P2-4 (`src/shared/providers/accounting.ts`).

## KI-10 · P3 · Desktop builds are Windows-only
**Evidence:** `electron-builder.config.js`, `Start-Automated-Video-Generator.bat/.ps1`;
roadmap lists macOS/Linux as pending `[E]`.
**Fix:** P4.

## KI-11 · P3 · Optional local-AI features require manual external installs
**Symptom:** ComfyUI / CogVideoX / AnimateDiff / Real-ESRGAN / rembg need separate installs.
**Evidence:** `README.md` quick-start step 5 `[C]`.
**Impact:** users believe the feature is missing rather than optional.
**Fix:** documentation clarity; a `doctor` check that reports availability.

## KI-12 · P3 · Repository has no engineering memory in-tree
**Symptom:** decisions and state lived only in chat/PRs.
**Evidence:** no `project-intelligence/` before this change `[E]`.
**Fix:** this directory (done).

---

## Out-of-scope but worth noting

- `docs/IMPROVEMENT_ASSESSMENT.md` proposes AI-generated B-roll and talking-head/avatar mode.
  Both are new capabilities, not defects; they belong to a product decision, not this register.
- The repo contains 11 `.mp4` demo assets and 4 `.png`s; media in git is acceptable here because
  they are small marketing assets, but new media should not be committed.

## Resolved 2026-12-08 (kept for the record)

| ID | Issue | Resolution |
|----|-------|-----------|
| K-01 | ffprobe shim ignored the bundled binary → hard failure without a global ffprobe | Resolver order `FFPROBE_BIN → $PREFIX/bin → PATH → bundled` |
| K-02 | Bundled ffmpeg lacks `drawtext`/`libass` → captions and brand text failed | `ffmpeg-static` shim prefers a full-featured system binary |
| K-03 | ffmpeg 7.1 rejects `"1 channels (FL)"` in AAC → `Conversion failed!` | `cl=mono` + `aformat=channel_layouts=mono` |
| K-04 | Bundled image pack absent (gitignore `images/` rule) → offline mode reported unavailable | Negation rules + 4 committed CC0 stills |
| K-05 | `getViewFile` accepted `C:\...` as relative on POSIX | Windows absolutes rejected everywhere |

## Open

| ID | Issue | Severity | Notes |
|----|-------|----------|-------|
| K-06 | A single scene without a visual blocks the whole job (gate X2/X1) even though bundled media is available | P2 | Offline fallback only triggers when *no* visual exists; partial backfill not implemented |
| K-07 | Stock-provider fetches use a 12 s timeout; slow networks drop scenes | P3 | Retries exist (2 attempts + backoff) but the budget is fixed |
| K-08 | Segmented render re-encodes every scene independently | P3 | No profiling yet; candidate for CRF/preset tuning |

## Resolved 2026-12-08 (second batch)

| ID | Issue | Resolution |
|----|-------|-----------|
| K-06 | A single scene without a visual blocked the whole job | Scenes with no candidate are bound to bundled media before verify/decide (D-012); verified on `job_1796740562159` |
| K-09 | `Dependency Review` CI job fails on every branch, including all Dependabot PRs | Repository setting: GitHub dependency graph is disabled. Owner action: Settings → Code security → enable Dependency graph. Not caused by any code change. |

## Resolved 2026-12-08 (third batch)

| ID | Issue | Resolution |
|----|-------|-----------|
| K-10 | `test:unit` silently skipped all of `tests/agentic/**` (390 tests) because of an unquoted glob mixed with literal paths | All patterns quoted (D-013); suite now runs 1001 tests |
| K-11 | Bundled music advertised but `assets/bundled/music/` did not exist | Two procedural CC0 beds committed (D-014) |
| K-12 | `revise-restitch-prod` wiped the shared temp root, breaking concurrent test files | Hook prunes only stale entries (D-015) |
| K-13 | Tests hardcoded `ffmpeg.exe` / `h264_mf` (Windows-only) | Resolve `ffmpeg-static` (shimmed) and encode with libx264 |

## Open 2026-12-08

| ID | Issue | Severity | Note |
|----|-------|----------|------|
| K-14 | Coverage gate margin is thin: CI reports 77.65% against a 77% floor | medium | One small refactor adding uncovered lines turns CI red. Local runs report ~74–76% because 12 network-gated tests skip, so the margin cannot be reproduced offline. Follow-up: add unit tests for `src/agentic/orchestrator/render.ts` pure helpers (currently 73.8%) instead of lowering the floor. |

## Resolved 2026-12-08 (fourth batch)

| ID | Issue | Resolution |
|----|-------|-----------|
| K-15 | Music trim/loop silently skipped: `-c copy` from WAV into an `.mp3` target | Encoder chosen by output extension (`processing/codec.ts`) |
| K-16 | Beds shorter than the video were never looped (`size=0`, 80% threshold) | Loop first, `-stream_loop`, trigger on `source < target` |
| K-17 | Offline fallback rendered without any music (`getOfflineMusic` had no caller) | Bundled bed attached to the offline manifest + preferred in the stock fallback |
| K-18 | Bundled beds were a single bare sine tone | Chord pads + `bedVersion` regeneration |

## Resolved 2026-12-08 (fifth batch)

| ID | Issue | Resolution |
|----|-------|-----------|
| K-19 | `render-e2e` hung 25+ minutes on `sudo apt-get update` with no timeout, blocking the PR | Uses the runner's preinstalled ffmpeg (verified for `drawtext`), bounded apt fallback, step timeouts (6/12 min) and a 20-minute job timeout |

| K-20 | Voiceover mux hung forever: unbounded `apad` + `-shortest` over `-c:v copy` on ffmpeg 7.0.2 | Pad bounded to `whole_dur`, explicit `-t` on every copy-mux, proven by the FL-voiceover E2E on the static build |

