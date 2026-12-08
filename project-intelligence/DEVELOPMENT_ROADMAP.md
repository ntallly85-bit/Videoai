# DEVELOPMENT_ROADMAP

Derived from `OPENHANDS_MASTER_SPECIFICATION.md` §7 and reconciled with the project's own
`docs/ROADMAP.md`. Where they disagree, this document explains why.

**Guiding rule:** the product does not need more features; it needs its existing features to be
provable. Phases are strictly ordered and gated.

---

## Phase P0 — Verification baseline 🔴 BLOCKING

**Goal:** reproduce a green build so every later claim is evidence-backed.

| # | Task | Done when |
|---|---|---|
| P0-1 | Install Node deps with `npm ci` on Node 22 | Install completes |
| P0-2 | `npm run typecheck` | exit 0 |
| P0-3 | `npm run lint` | 0 errors |
| P0-4 | `npm run test:unit` | 0 failures; skips listed |
| P0-5 | Coverage run | ≥ 77% lines |
| P0-6 | `npm run verify:mcp-doc` | exit 0 |
| P0-7 | `npm run doctor` | environment report captured |
| P0-8 | One real render: `npm run agentic -- --topic "smoke test" --orientation portrait` | MP4 produced, gates pass |
| P0-9 | Record all of the above in `TEST_REPORT.md` | Numbers replaced with real ones |

**Exit criterion:** P0-1..P0-9 green, results committed to `TEST_REPORT.md`.

**Blocker today:** dependencies were not installed (task boundary). Nothing downstream can be
marked verified until P0 is done.

---

## Phase P1 — Truth and hygiene 🔴 HIGH

| # | Task | Rationale | Done when |
|---|---|---|---|
| P1-1 | Add `scripts/report-test-health.mjs` that emits suite size, pass/fail/skip, coverage, typecheck/lint status as JSON + markdown | Removes hand-typed numbers (the root cause of the 487/700/947 conflict) | Script runs in CI; docs reference its output |
| P1-2 | Replace hard-coded numbers in `README.md`, `docs/TESTING.md`, `docs/ROADMAP.md`, `docs/IMPROVEMENT_ASSESSMENT.md` | Trust | No numeric test claims remain in prose |
| P1-3 | Triage 10 Dependabot PRs one at a time | Unpatched majors are the largest standing risk | Each merged with green CI or closed with a recorded reason |
| P1-4 | Write `docs/UPSTREAM_SYNC.md`; add `upstream` remote; measure divergence | `package.json` points at a different owner than the remote | Divergence list committed |
| P1-5 | Correct the MCP tool count (code has 59 `registerTool(` calls; a doc says 60) | Small but visible inconsistency | Doc matches generated reference |

**Exit criterion:** P1 complete; no documentation claim contradicts the code.

---

## Phase P2 — Provider consolidation 🟡 MEDIUM-HIGH

| # | Task | Done when |
|---|---|---|
| P2-1 | `src/shared/providers/registry.ts` — declare every provider with `id`, `kind`, `classification` (LOCAL/FREE/FREE_WITH_KEY/FREE_WITH_QUOTA/PAID), `credential_env`, `capabilities`, `pricing` | Unit tests for validation + ordering |
| P2-2 | `src/shared/providers/router.ts` — ordered fallback honouring classification | Test: paid never selected without opt-in |
| P2-3 | `src/shared/providers/health.ts` — circuit breaker + probe | Test: opens after N failures, half-opens after cooldown |
| P2-4 | `src/shared/providers/accounting.ts` — local usage/cost ledger | Test: cost math, budget ceiling |
| P2-5 | Migrate one call site as pilot (vision verification in `src/services/ai.service.ts`) | Existing tests still pass; new tests cover the registry path |
| P2-6 | Surface provider health + spend in `/health` and the portal | Manual verification + test |

**Exit criterion:** adding a provider is a data change; no pipeline file is edited.

---

## Phase P3 — Reliability 🟡 MEDIUM

| # | Task | Done when |
|---|---|---|
| P3-1 | Reproduce the reported ffmpeg test flakiness on a 2-core/6 GB profile | Failure recorded with logs |
| P3-2 | Stabilise (timeouts, serialisation, temp dirs, lavfi concurrency) | 10 consecutive green runs |
| P3-3 | Add a memory ceiling assertion to the render E2E | Test fails if RSS > 2 GB |
| P3-4 | Document the reference hardware profile | `RESOURCE_PROFILE.md` updated |

---

## Phase P4 — Platform reach 🟢 MEDIUM-LOW

| # | Task |
|---|---|
| P4-1 | Evaluate `electron-builder` targets for macOS/Linux; record feasibility |
| P4-2 | Ship builds, or record the decision not to and why |

---

## Phase P5 — Roadmap features 🟢 LOW

Only after P0–P3 are complete. Candidate order (value per unit risk):

1. Template system (M5) — high user value, contained in Remotion + config.
2. Custom subtitle styling (M6) — finish the partially built pieces.
3. OpenAPI/Swagger (M1) — enables third-party clients; also fixes API docs drift.
4. Visual timeline editor (M4) — largest effort; needs a design spike first.

---

## Reconciling with `docs/ROADMAP.md`

| Project roadmap item | This roadmap | Note |
|---|---|---|
| "947+ unit tests" (v5.5) | Superseded by P1-1 | Count must be generated, not stated |
| "Stabilize ffmpeg-flaky tests" (Open) | P3 | Promoted: flaky tests destroy trust in every other result |
| "Swagger/OpenAPI" (Low) | P5-3 | Promoted from Low to Medium because hand-written `docs/API.md` already drifts |
| "Plugin system" (✅ Done) | Not planned | Verified present: 33 plugin files |
| "Visual timeline editor" (High, v6–v7) | P5-4 | Kept High for v6, but gated behind P0–P3 |
| "Cloud rendering queue" (v7+) | Out of scope | Contradicts the self-hosted, no-infrastructure promise |

## Sequencing rationale

- P0 before everything: without a green baseline, "fixes" are unverifiable.
- P1 before P2: dependency and documentation drift compound; provider refactor will touch many
  files and must land on a trustworthy suite.
- P2 before P3: reliability work is easier once provider selection is one module.
- P5 last: new features on an unverified base create more documentation debt.
