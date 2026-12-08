# NEXT_ACTIONS

Ordered queue. The top unblocked item is always the next thing to do. Re-rank after each batch
using the priority function in `OPENHANDS_MASTER_SPECIFICATION.md` §6.2.

**Updated:** 2026-12-08 · after the initial discovery/specification batch.

---

## Immediate queue

| # | Action | Why now | Blocked by | Owner authority |
|---|---|---|---|---|
| 1 | `npm ci` on Node 22, then `npm run typecheck && npm run lint && npm run test:unit` | Everything else is guesswork until the baseline is known | Nothing (needs network) | Autonomous |
| 2 | Capture versions (`node -v`, `npm -v`, `python --version`, `ffmpeg -version`) and `npm run doctor` output | Environment facts belong in `RESOURCE_PROFILE.md` | #1 | Autonomous |
| 3 | Run one render: `npm run agentic -- --topic "smoke test" --orientation portrait`; ffprobe the output | Proves the core product actually works on this host | #1, ffmpeg | Autonomous |
| 4 | Fill `TEST_REPORT.md` §1 with real results | Closes KI-01 | #1–#3 | Autonomous |
| 5 | Add `scripts/report-test-health.mjs` and wire it into CI | Closes KI-02 at the root | #1 | Autonomous |
| 6 | Replace prose test numbers in `README.md`, `docs/TESTING.md`, `docs/ROADMAP.md`, `docs/IMPROVEMENT_ASSESSMENT.md` with the generated report | Closes KI-02 | #5 | Autonomous |
| 7 | Triage Dependabot PRs #1–#10, one commit each, CI green | Closes KI-03 | #1 | Autonomous for merges after CI; **ask** before any force-push |
| 8 | Write `docs/UPSTREAM_SYNC.md`; add `upstream` remote; produce a divergence list | Closes KI-04 | #1 | Autonomous (read-only remote) |

## Then (P2 — provider consolidation)

| # | Action | Notes |
|---|---|---|
| 9 | Design `src/shared/providers/registry.ts` types (classification, capabilities, pricing, credential_env) | Pilot on vision verification only |
| 10 | Implement registry + router + health + accounting with unit tests | Mirror the proven breaker semantics: threshold → open → cooldown → half-open |
| 11 | Migrate `src/services/ai.service.ts` to the registry | Keep `AI_PROVIDER` env behaviour working |
| 12 | Surface provider health/spend in `/health` and the portal | Test with a forced provider failure |

## Then (P3 — reliability)

| # | Action | Notes |
|---|---|---|
| 13 | Reproduce ffmpeg flakiness on a 2-core/6 GB profile | Do not just raise timeouts |
| 14 | Fix root cause; 10 consecutive green runs | Record the failure mode |
| 15 | Add RSS ceiling assertion to the render E2E | 2 GB target |

## Later (P4/P5)

| # | Action |
|---|---|
| 16 | macOS/Linux Electron feasibility spike, then build or document the decision |
| 17 | OpenAPI generation for `src/adapters/http/api-routes.ts` + CI validation |
| 18 | Template system (v5.5 roadmap item) |
| 19 | Finish custom subtitle styling |
| 20 | Visual timeline editor design spike |

---

## Explicitly not next (and why)

| Tempting task | Why it is deferred |
|---|---|
| AI-generated B-roll as default | New capability on an unverified base; contradicts the "free/local by default" path until accounting exists |
| Talking-head / avatar mode | Large new surface; product decision required |
| Cloud render queue | Contradicts the self-hosted promise; roadmap v7+ |
| Rewriting provider code into a dependency | The repo already supports 10 gateways; structure is the gap, not reach |
| Bulk-merging all Dependabot PRs at once | Three majors; one bad merge would take the whole CI down and hide the cause |

## Definition of "batch complete"

A batch is complete when:

1. The change is implemented and wired into every affected runtime.
2. `typecheck`, `lint`, `test:unit` are green (or the failure is recorded with a reason).
3. `CURRENT_STATE.md`, `TEST_REPORT.md` and this file are updated.
4. Nothing in the docs contradicts the code.

## 2026-12-08 — next batch

1. **P2-3 · Partial-visual offline backfill** (highest value): when the gate fails because *some*
   scenes have no approved visual, bind bundled media to exactly those scenes and re-run the gate,
   instead of aborting the job. Acceptance: a 3-scene job with 1 unresolvable scene still renders,
   the decision report shows the bundled source per scene, and post-render checks X7–X15 pass.
2. **P3-1 · Render profiling**: measure per-scene encode time and total wall clock for a 5-scene
   job; record p50/p95 in `RESOURCE_PROFILE.md` before touching presets.
3. **P0-6 · E2E harness**: promote the manual render into `npm run test:render` in CI (needs a
   network-optional fixture that uses only bundled assets).
4. **P5-1 · Release**: update `CHANGELOG.md`, bump the minor version, open the PR for review.

## 2026-12-08 — after P2-3

1. **P3-1 · Render profiling**: per-scene encode time and total wall clock for a 5-scene job;
   record p50/p95 in `RESOURCE_PROFILE.md` before touching presets.
2. **P0-6 · E2E harness in CI**: promote the manual render into `npm run test:render` using a
   bundled-only fixture (no network), so the acceptance path is guarded automatically.
3. **K-09 · Owner action**: enable the GitHub dependency graph so `Dependency Review` stops failing.
4. **P5-1 · Release**: `CHANGELOG.md` + version bump once the PR is reviewed.

## 2026-12-08 — after P0-6 / P3-1 / P5-1

1. **K-09 · Owner action**: enable the repository dependency graph so `Dependency Review` stops failing.
2. **P3-2 · Segmented path profiling**: repeat the RESOURCE_PROFILE measurements with `AGENTIC_SEGMENTED=1`, plus captions on, to see where the extra seconds go.
3. **P2-4 · Provider resilience**: retry with backoff on the 12 s stock-provider timeout so backfill is the exception, not the norm.
4. **P4-1 · UX**: surface the backfill ratio in the CLI summary so a mostly-bundled video is visible before delivery.

## 2026-12-08 — after 5.1.1

1. **Re-run a full offline job** end-to-end and confirm the log shows
   `🎵 Bundled music bed` with no `Trim skipped` warning, then listen to the tail
   of the output past the 60 s mark.
2. **K-09 · Owner action**: enable the repository dependency graph.
3. **K-14 · Coverage margin**: add unit tests for `render.ts` helpers rather than lowering the floor.
4. **P3-2 · Segmented profiling** with `AGENTIC_SEGMENTED=1`.
