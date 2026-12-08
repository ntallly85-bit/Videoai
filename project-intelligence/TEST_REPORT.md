# TEST_REPORT

**Report date:** 2026-12-08 · **Commit:** `2ad6d2d` · **Branch:** `main`

---

## 0. Headline — read this first

> **I did not execute the test suite in this session.**
>
> Dependencies were not installed (`node_modules` is absent `[E]`), and installing them was
> outside the boundary of the discovery/documentation task. Every result below is therefore
> either **configuration evidence** (what CI is set up to do) or **a claim from the project's
> own documentation**, explicitly labelled as unverified.

This is the single most important item in the repository's engineering memory: the project's
real test status is currently **unknown**, not "passing".

---

## 1. Status summary

| Check | Status | Basis |
|---|---|---|
| `npm run typecheck` | ⛔ Not run | No `node_modules` |
| `npm run lint` | ⛔ Not run | No `node_modules` |
| `npm run test:unit` | ⛔ Not run | No `node_modules` |
| Coverage ≥ 77% | ⛔ Not run | No `node_modules` |
| `npm run verify:mcp-doc` | ⛔ Not run | No `node_modules` |
| Render E2E (`tests/agentic/e2e/pipeline.test.ts`) | ⛔ Not run | Needs deps + ffmpeg |
| Python speech smoke | ⛔ Not run | `venv/` state unknown |
| Docker build | ⛔ Not run | Out of scope |

## 2. What *is* verified about testing (static)

| Fact | Value | Command |
|---|---|---|
| Test files | 155 (`*.test.ts`) | `git ls-files '*.test.ts' \| wc -l` |
| Test files under `src/` | 97 | `git ls-files 'src/**/*.test.ts' \| wc -l` |
| Test directories | `tests/agentic/{ai,delivery,management,media,operations,pipeline,plugins,e2e}`, `tests/manual` | `find tests -type d` |
| Runner | Node built-in `node:test` + `node:assert/strict` | `package.json` `test:unit` |
| CI Node version | 22 | `.github/workflows/ci.yml` |
| Coverage floor | 77 (`MIN_LINE_COVERAGE: 77`) | `.github/workflows/ci.yml` |
| MCP doc freshness gate | `npm run verify:mcp-doc` | `.github/workflows/ci.yml` |
| Render E2E excluded from unit run | `'src/**/!(render.e2e).test.ts'` glob | `package.json` |

## 3. Test entry points

```bash
npm run test          # typecheck + unit
npm run test:unit     # unit/integration (excludes render.e2e)
npm run test:unit:all # includes render.e2e
npm run test:render   # tsx --test tests/agentic/e2e/pipeline.test.ts
npm run test:e2e      # alias of test:render
npm run test:coverage # coverage report
```

## 4. Claims made by the project (unverified here)

| Source | Claim |
|---|---|
| `docs/TESTING.md` §0 | "~700+ run · ~0 fail · ~8 skipped"; `tsc` clean; 3 real videos rendered |
| `docs/TESTING.md` intro | "487+ pass / 0 fail / 8 skipped" |
| `docs/ROADMAP.md` | "947+ unit tests" shipped 2026-08 |
| `docs/IMPROVEMENT_ASSESSMENT.md` | "487+ unit tests across 75 files", `npm audit --omit=dev` = 0 vulnerabilities |

**These four numbers cannot all be true simultaneously.** They are not necessarily lies — they
were probably accurate on different dates — but a reader cannot tell which is current. This is
the concrete justification for roadmap task P1-1 (`scripts/report-test-health.mjs`).

## 5. Known skips and their justification

`docs/TESTING.md` §6 states that network-dependent image-provider tests (Wikimedia, MetMuseum)
skip when the host is unreachable, so CI does not require external network or API keys. `[C]`

**Assessment:** acceptable, provided the skip is visible in the log and the same code paths are
covered by a local fixture test. A skipped test that silently covers a whole provider is a gap.

## 6. What must be run to close this report

```bash
# 1. Node side
npm ci
npm run typecheck
npm run lint
npm run test:unit 2>&1 | tee test-suite.log
node --import tsx --experimental-test-coverage --test \
  --experimental-test-module-mocks 'src/**/!(render.e2e).test.ts' remotion/**/*.test.ts \
  | node scripts/check-coverage.mjs

# 2. Render side (needs ffmpeg)
npm run doctor
npm run agentic -- --topic "smoke test" --orientation portrait
ffprobe -v error -show_entries stream=codec_name,width,height -of json output/<id>/*.mp4

# 3. Python speech
pip install -r requirements.txt
# then run the speech smoke path documented in docs/TESTING.md
```

## 7. Reporting template for the next run

```
Date / commit:
Node / npm / Python / ffmpeg versions:
typecheck:      pass|fail  (duration)
lint:           pass|fail  (errors / warnings)
test:unit:      run=N pass=N fail=N skip=N  (duration)
coverage:       NN.NN% lines  (floor 77)
render E2E:     pass|fail  (output file, resolution, duration)
speech smoke:   pass|fail  (backend used)
npm audit:      N high / N critical
Notes / flakes:
```

## Run 2026-12-08 · post-fix baseline (branch `openhands/videoai-production-hardening`)

```
command:        npm run test:unit
tests:          608
pass:           596
fail:           0
skipped:        12   (10 network-gated provider suites, 2 PowerShell-only async-runner tests)
duration:       ~122 s
typecheck:      pass (tsc --noEmit, exit 0)
lint:           0 errors / 2863 warnings (pre-existing baseline)
doctor:         7/7 healthy · 0 warnings · 0 blockers
render E2E:     pass — job_1796739638311, 19.02 s, 720x1280, h264 + aac 44.1 kHz mono, 2.1 MB
post-render:    X7–X15 all pass (valid file, duration, audio, no black/frozen frames,
                loudness peak -14.5 dBFS, dimensions, web-compatible codec)
coverage:       enforced at floor 77 lines by scripts/check-coverage.mjs
speech smoke:   pass — edge-tts 7.4.2, "Successful: 3/3" scenes
npm audit:      not run in this environment
Notes:          failures before this batch were environment/version defects (missing bundled
                ffprobe fallback, bundled ffmpeg without drawtext, ffmpeg 7.1 AAC layout
                strictness, win32-hardcoded ffprobe candidate) — all reproduced and fixed.
```
