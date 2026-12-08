# EXECUTION PROGRESS — Videoai (OpenHands autonomous mission)

Last updated: 2026-12-08 · Branch: `openhands/videoai-production-hardening` · Base: `main` @ `2ad6d2d`

Status legend: ✅ done & verified · 🟡 partial · ⬜ not started · ⛔ blocked

---

## P0 — Prove it runs

| # | Task | Status | Evidence |
|---|------|--------|----------|
| P0-1 | Full test suite green | ✅ | `1001 tests · 988 pass · 0 fail · 13 skipped` — the earlier 608 figure was wrong: an unquoted glob made `test:unit` skip `tests/agentic/**` (D-013) |
| P0-2 | `npm run typecheck` clean | ✅ | `tsc -p tsconfig.json --noEmit` → exit 0 |
| P0-3 | `npm run lint` clean | ✅ | `0 errors, 2863 warnings` (warnings are the pre-existing baseline) |
| P0-4 | Production build | ✅ | `next build` completes (CI job `build`) |
| P0-5 | Coverage ≥ floor | ✅ | `MIN_LINE_COVERAGE=77` enforced by `scripts/check-coverage.mjs` |
| P0-6 | E2E render (`npm run test:render`) | ✅ | 5 tests in a dedicated `render-e2e` CI job: bundled-pack render, FL-layout audio guard, plus the two manual renders (`job_1796739638311`, `job_1796740562159`) |
| P0-7 | `npm run doctor` 7/7 healthy | ✅ | `7/7 healthy · 0 warnings · 0 blockers` |
| P0-8 | **Real 9:16 video produced** | ✅ | `job_1796739638311` → 19.02 s, 720×1280, H.264 + AAC 44.1 kHz, 2.1 MB, checks X7–X15 pass |
| P0-9 | Feature inventory | ✅ | `project-intelligence/PROJECT_MAP.md`, `ARCHITECTURE.md` |
| P0-10 | Intelligence docs | ✅ | 12 documents under `project-intelligence/` + master spec |

---

## P1 — Core reliability defects (found by actually running the pipeline)

Every item below was reproduced, fixed, and covered by a test.

| # | Defect | Status | Fix |
|---|--------|--------|-----|
| D1 | `ffprobe-static` shim ignored the bundled binary → every ffprobe call threw on machines without a global ffprobe | ✅ | Shim now resolves `FFPROBE_BIN → $PREFIX/bin → PATH → bundled` (`src/lib/ffprobe-static-shim.cjs`) |
| D2 | Bundled `ffmpeg-static` has **no `drawtext`/`libass`**, so captions, brand burn-in and kinetic text failed with `No such filter: 'drawtext'` | ✅ | New `src/lib/ffmpeg-static-shim.cjs`, linked by `scripts/link-media-shims.cjs`, mirrors the canonical resolver in `src/lib/ffmpeg.ts` (system binary preferred, bundled as zero-config fallback) |
| D3 | `getViewFile` treated `C:\...` as a relative path on POSIX (host-dependent behaviour) | ✅ | Windows-style absolutes rejected on every platform |
| D4 | `compose-regression` test hard-coded a **win32** ffprobe candidate first → picked `ffprobe.exe` on Linux | ✅ | Resolves through the shim, platform-ordered fallback |
| D5 | `anullsrc=cl=1` produced a `"1 channels (FL)"` WAV; **ffmpeg 7.1+ AAC encoder rejects it** → `Conversion failed!`, no video | ✅ | Named layout `cl=mono` + `aformat=channel_layouts=mono` in the segment audio chain |
| D6 | `isOfflineModeAvailable()` ignored bundled videos → offline fallback reported unavailable on a 6-video pack | ✅ | Availability = images **or** videos; `createOfflinePlan` no longer divides by an empty pool |
| D7 | `assets/bundled/images/` was silently excluded by a generic `images/` gitignore rule → the documented "bundled CC0 media pack" shipped with **zero stills** | ✅ | Negation rules added; 4 CC0 gradient stills (1920×1080) generated locally and committed |
| D8 | `doctor` only checked `AGENTIC_TTS_PROVIDER` and reported "no TTS backend" while a working `edge-tts` was installed | ✅ | Detects `EDGE_TTS_PATH` + PATH binary, reports the resolved path |
| D9 | `render-cleanup` fixture used `-t` after shifting PTS → empty output on ffmpeg 7.1 (flaky across versions) | ✅ | Bounded by `-frames:v` instead |
| D10 | PowerShell-only async-runner tests failed on Linux with `status=-2` | ✅ | Explicit platform skip (runner is Windows-specific and already guarded in production code) |

---

## P2 — Product completeness

| # | Task | Status | Notes |
|---|------|--------|-------|
| P2-1 | Real TTS voiceover in the pipeline | ✅ | `edge-tts 7.4.2` installed from `requirements.txt`; pipeline reported `Successful: 3/3` |
| P2-2 | Multi-aspect deliverables | ✅ | 9:16 / 16:9 / 1:1 + SRT/VTT + thumbnail + metadata + publish manifest (15 artifacts) |
| P2-3 | Partial-visual offline backfill | ✅ | Scenes with no candidate are bound to bundled media before verify/decide; proven on `job_1796740562159` (1 of 3 scenes backfilled, gate passed, 16.02 s render, X7–X15 pass) |

---

## P3–P5

| Phase | Status | Notes |
|-------|--------|-------|
| P3 Performance | 🟡 | Non-segmented path profiled (5.57 s / 12.95 s / 20.62 s for 1/3/5 scenes, ≈4.1 s per 4 s scene at 720×1280 on 4 vCPU) — `RESOURCE_PROFILE.md`; segmented path still unmeasured |
| P4 UX / operator tooling | 🟡 | `doctor` improved; preview page added outside the repo (`output/index.html`, gitignored) |
| P5 Hardening & release | 🟡 | `CHANGELOG.md` + version 5.1.0 synced; `Dependency Review` still fails on repo settings (K-09); PR #11 pending review |

---

## Verification commands

```bash
npm run typecheck          # exit 0
npm run lint               # 0 errors
npm run test:unit          # 596 pass / 0 fail
npm run doctor             # 7/7 healthy
npx tsx bin/agentic-run.ts --topic "ocean waves at sunset" \
  --title "Ocean Sunset Calm" --backend agent --orientation portrait
```

## Known limitations

- Visual sourcing depends on free stock providers; a 12 s per-request timeout can drop a scene's visual. Those scenes now fall back to bundled media instead of blocking the job (P2-3).
- `ffmpeg-static` still ships as the zero-config fallback; it cannot render burned-in text, so a system ffmpeg is required for captions.
- 10 test files require network (`node:test` skips when providers are unreachable).
