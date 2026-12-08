# DECISION_LOG

Chronological record of engineering decisions. Each entry states the decision, the evidence,
the alternatives rejected, and what would cause a revisit.

Format: `D-<n>` · date · status (`accepted` / `pending` / `superseded`)

---

## D-001 · 2026-12-08 · accepted
**Adopt the existing hexagonal architecture; do not restructure.**

- **Evidence:** `docs/ARCHITECTURE.md` and `docs/ARCHITECTURE_REFACTOR_ROADMAP.md` describe a
  completed "one core, many adapters" refactor; the directory layout matches it `[E]`.
- **Alternatives rejected:** monorepo split (explicitly rejected by the project's own roadmap);
  rewriting in Python (98.7k TS lines, Remotion is React-only).
- **Consequences:** all new cross-cutting capability goes into `src/shared/`, never into an
  adapter.
- **Revisit if:** adapters start importing domain internals again (drift), or the desktop app
  diverges from the web app in behaviour.

## D-002 · 2026-12-08 · accepted
**Harden and consolidate before adding features.**

- **Evidence:** 0 TODOs in `src/`+`remotion/` `[E]`; roadmap shows v5.x feature-complete `[C]`;
  the standing risks are dependency and documentation drift `[E]`.
- **Alternatives rejected:** starting on the v6 visual timeline editor (high effort, would sit
  on an unverified base).
- **Consequences:** Phase P0–P3 outrank every feature request until complete.
- **Revisit if:** a user-reported defect blocks the core path (that becomes P0).

## D-003 · 2026-12-08 · accepted
**Documentation numbers must be generated, never typed.**

- **Evidence:** `docs/TESTING.md` states "487+ pass" and "~700+ run"; `docs/ROADMAP.md` states
  "947+ unit tests"; `docs/IMPROVEMENT_ASSESSMENT.md` states "487+ unit tests across 75 files"
  while `git ls-files '*.test.ts'` returns 155 `[E]`.
- **Decision:** add `scripts/report-test-health.mjs`; prose references its output only.
- **Alternatives rejected:** manually updating the numbers (they will drift again).
- **Revisit if:** the script itself cannot run in CI for some reason.

## D-004 · 2026-12-08 · accepted
**Treat this clone as a downstream fork until proven otherwise.**

- **Evidence:** `package.json` `repository.url` and `bugs.url` point at
  `itsPremkumar/Automated-Video-Generator`; `LICENSE` is "Copyright (c) 2026 Premkumar"; the
  git remote is `ntallly85-bit/Videoai` `[E]`.
- **Decision:** do not rewrite the package metadata; document the relationship and add a sync
  policy (`docs/UPSTREAM_SYNC.md`, P1-4) before making divergent changes to shared files.
- **Alternatives rejected:** renaming/rebranding the package (would break `npx` consumers and
  the published MCP bin name).
- **Revisit if:** the owner confirms this is an independent product rather than a fork.

## D-005 · 2026-12-08 · accepted
**Introduce a provider registry in `src/shared/`, not a new dependency.**

- **Evidence:** provider selection is spread across `AI_PROVIDER`, `TTS_PROVIDER`,
  `AI_GATEWAY_TYPE` and per-module fallback ladders `[E]` (`.env.example`, `src/services/ai.service.ts`).
  The repo already supports 10 AI gateways, so *reach* is not the gap; *structure* is.
- **Alternatives rejected:** adopting an external AI-gateway SDK (adds a dependency to solve a
  problem the repo already solves ad hoc).
- **Consequences:** P2 work; pilot on vision verification.
- **Revisit if:** an upstream standard (e.g. OpenRouter-style router) becomes a hard requirement.

## D-006 · 2026-12-08 · accepted
**Never mark a capability "verified" without execution evidence.**

- **Evidence:** this session could not install dependencies (task boundary), so runtime claims
  are unverifiable here.
- **Decision:** status markers `✅/🟨/🟧/⬜/🔵/⛔` are mandatory in all project-intelligence
  documents.
- **Consequences:** the baseline documents deliberately contain no ✅ for runtime behaviour.

## D-007 · 2026-12-08 · pending (needs user input)
**Should the 10 Dependabot PRs be merged in bulk or one-by-one?**

- **Evidence:** 10 open PRs, all dependency bumps; three bump GitHub Actions majors
  (`actions/checkout` 4→7, `actions/setup-node` 4→7, `docker/build-push-action` 6→7) `[E]`.
- **Recommendation:** one-by-one, CI green each time; read the changelog for each major.
- **Why pending:** merging requires a push, which is outside this task's authority.

## D-008 · 2026-12-08 · pending (needs measurement)
**Is the ffmpeg test flakiness a resource problem or a correctness problem?**

- **Evidence:** `docs/ROADMAP.md` lists "Stabilize ffmpeg-flaky tests on 6 GB-RAM boxes
  (lavfi parallel)" as Open `[C]`.
- **Needed:** P3-1 reproduction with logs on a constrained profile before choosing a fix.
- **Do not** simply raise timeouts; that hides the symptom.

## D-009 · 2026-12-08 · accepted
**Keep Python confined to speech.**

- **Evidence:** `requirements.txt` is only `edge-tts` + `yt-dlp`; `src/speech/` holds the shims `[E]`.
- **Consequences:** no new Python service without a recorded decision; the TS core stays the
  single pipeline authority.

## D-010 · 2026-12-08 · accepted
**Route every `ffmpeg-static` consumer through a resolver shim instead of editing ~30 call sites.**

The bundled `ffmpeg-static` build has no `libfreetype`/`libass`, so `drawtext`, `subtitles` and `ass`
are missing. Captions, brand burn-in and kinetic text therefore failed with
`No such filter: 'drawtext'` while a full-featured system ffmpeg was installed.

Evidence: `ffmpeg -filters` on the bundled 7.0.2 build lists no `drawtext`; the same command on
`/usr/bin/ffmpeg` (7.1.5) lists it. `src/lib/ffmpeg.ts` already documented "one canonical way to
resolve ffmpeg", but ~30 modules imported `ffmpeg-static` directly.

Decision: add `src/lib/ffmpeg-static-shim.cjs` (resolution order `FFMPEG_BIN → $PREFIX/bin → PATH →
bundled`) and link it from `scripts/link-media-shims.cjs`, the mechanism already used for
`ffprobe-static` and `@remotion/bundler`. One file fixes every call site and keeps the zero-config
fallback.

Rejected: (a) editing every importing module — large diff, high regression risk, easy to drift again;
(b) shipping a custom ffmpeg build — heavy, needs per-platform binaries.

Revisit if: the bundled binary starts shipping libfreetype/libass, or a platform shows that a system
ffmpeg is consistently worse than the bundled one.

## D-011 · 2026-12-08 · accepted
**Pin a named audio channel layout instead of trusting input layouts.**

`anullsrc=cl=1` (the silent-voiceover fallback) writes a WAV whose layout probes as
`1 channels (FL)`. ffmpeg 7.1+ refuses that layout in the AAC encoder:
`Unsupported channel layout "1 channels (FL)"` → `Conversion failed!` → no video at all.

Evidence: the same filter chain encodes fine with `aformat=channel_layouts=mono` and fails without
it, on the exact WAV produced by `makeSilentTrack`.

Decision: use `anullsrc=...:cl=mono` when writing the silent track, and append
`aformat=channel_layouts=mono` to the segment audio chain so any odd input is normalised.

Revisit if: the pipeline starts producing stereo narration where downmixing to mono is undesirable.

## D-012 · 2026-12-08 · accepted
**Backfill only the scenes that have no visual candidate, rather than aborting the job.**

`pipeline.ts` already had an offline fallback, but it required `!hasVisuals` — i.e. *every* scene
empty. One slow provider (12 s timeout) therefore killed a job that had 2 of 3 visuals resolved.

Decision: after acquisition, bind a bundled asset to each scene that has **no** candidate at all,
then let those candidates flow through the normal verify/decide path. Consequences: the gate's X2/X1
checks pass naturally, the decision report shows `source: bundled-offline` for exactly those scenes,
and no new bypass exists — a bundled asset still has to pass verification.

Note: `ScenePlan` carries `sceneNumber` (1-based) while candidates are keyed by the 0-based array
index (see `acquire.ts`), so the mapping is explicit.

Rejected: (a) making the gate tolerant of missing scenes — hides a real defect and ships a
broken video; (b) rerunning acquisition — same flaky providers, same outcome.

Revisit if: bundled backfill starts masking genuine script/planning errors (watch the ratio of
backfilled scenes per job).

## D-013 · 2026-12-08 · accepted
**Quote every test glob in `test:unit`.**

`test:unit` passed three patterns, only two of them quoted. Bash expanded the unquoted
`remotion/**/*.test.ts` into literal paths (globstar off ⇒ one level), and once the argument
list mixed literal files with globs, node expanded `'tests/**/*.test.ts'` as if `**` matched
nothing — so `tests/agentic/**` (390 tests) never ran while the job reported green.

Quoting all three makes node own the expansion. Result: 1001 tests (was 614 reported),
6 failures surfaced and fixed. CI's green badge had been hiding them.

Rejected: switching to `node --test` discovery without patterns — it would also pick up the
render E2E files, which need their own job and a longer timeout.

## D-014 · 2026-12-08 · accepted
**Ship procedurally generated music in the bundled pack.**

`bundledMusic()` promised music and the offline mode advertised it, but `assets/bundled/music/`
did not exist (and `music/` was gitignored). Two 31 s beds are now synthesised with ffmpeg
(`aevalsrc` chord pads + lowpass + tremolo + echo) and committed: no third-party rights, no
download, ~1 MB total. The same defect class as the images (K-04): a promise with no asset.

## D-015 · 2026-12-08 · accepted
**Never wipe a shared temp root from a test hook.**

`revise-restitch-prod.test.ts` deleted `workspace/tmp/tests` in `before()` to free RAM. With
`--test-concurrency=2` that directory belongs to sibling files too, so fixtures vanished
mid-run ("input not found", ffmpeg write failures). The hook now prunes entries older than
30 minutes, which keeps the RAM goal without racing.

## D-016 · 2026-12-08 · accepted
**Transcode in the music processing stages; never `-c copy` across containers.**

The pipeline normalises the bed to WAV and then asks the processor for `.mp3`.
`trimAudio` and `loopAudio` copied the stream verbatim, so ffmpeg failed with
"Exactly one MP3 audio stream is required" and the stage was skipped with a
warning. Encoder selection now derives from the output extension
(`processing/codec.ts`), and every stage keeps only the first audio stream.

## D-017 · 2026-12-08 · accepted
**Loop before trim, and loop whenever the bed is shorter than the video.**

Two independent defects kept music off the tail of long videos: `aloop=...:size=0`
loops zero samples, and the loop stage only ran below 80% of the target. A 60 s
bed under a 75 s video therefore ended 15 s early. Looping now runs first (so the
fade lands at the real end, not at the loop seam), uses `-stream_loop`, and
triggers on `source < target`.

## D-018 · 2026-12-08 · accepted
**Generated beds are chord pads and carry a `bedVersion`.**

The bundled beds were one bare sine each (a 60 s 220 Hz tone), which reads as a
test signal under narration. They are now four-note chord pads, and the sidecar
records `bedVersion` so installs with the old tone regenerate on the next run
instead of keeping it forever.

## D-019 · 2026-12-08 · accepted
**Trust the runner's ffmpeg; bound every external install.**

`render-e2e` ran `sudo apt-get update && sudo apt-get install -y ffmpeg` and hung
for 25+ minutes without failing, so the PR check sat "in progress" indefinitely.
ubuntu-latest already ships a full-featured ffmpeg, so the install is now only a
fallback: verify `drawtext` first, install with `Acquire::*Timeout` and
`--no-install-recommends` when it is missing, and give the step and job explicit
timeouts so a hang fails fast instead of blocking review.

## D-020 · 2026-12-08 · accepted
**Never pad audio without a duration; never rely on `-shortest` alone.**

`apad` with no argument produces an infinite stream. `-shortest` is supposed to
stop the mux when the video ends, but with `-c:v copy` on ffmpeg 7.0.2 it does
not: the voiceover merge for a 5s clip ran for 6+ minutes at 128% CPU. Every
pad is now `apad=whole_dur=<video length>` and every copy-mux passes `-t` as a
hard cap. A hang is worse than a failure — it burns the whole CI budget and
tells nobody anything.

## D-021 · 2026-12-08 · accepted
**CI uses the shipped `ffmpeg-static` binary instead of installing ffmpeg.**

ubuntu-26.04 (the current `ubuntu-latest`) has no ffmpeg, so the job fell back to
`apt-get update`, which hung for 25+ minutes. `npm ci` already downloads
`ffmpeg-static`, and `src/lib/ffmpeg-static-shim.cjs` prefers it when no system
build exists — so CI now exercises the exact zero-config path users get, with no
network install and no third-party action.

