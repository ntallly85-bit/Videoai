# AGENTS.md

Repository-specific notes for agents working on VideoAI.

## Commands

- Typecheck: `npx tsc -p tsconfig.json --noEmit`
- Full tests: `npm run test:unit` (node:test; needs `--experimental-test-module-mocks`, already in the script)
- Single test: `node --import tsx --test --test-timeout=120000 src/path/to/file.test.ts`
- Dev server: `npm run serve:termux` on Android/Termux (selects the FFmpeg renderer), `npm run dev` elsewhere

## Media binaries

Never call `ffmpeg`/`ffprobe` directly. Use `src/lib/ffmpeg.ts` (`ffmpegPath`, `runFfmpeg`) and
`src/lib/ffprobe.ts` (`ffprobePath`, `probeMediaSync`); both honour `FFMPEG_BIN`/`FFPROBE_BIN` and
cache resolution. Tests must use the same helpers so they run on any platform.

## Production pipeline

- `src/video-generator.ts` owns the asset stage and writes two artefacts per job:
  `scene-data.json` (render input) and `production.json` (per-stage diagnostics, resume state).
- Stage bookkeeping lives in `src/agentic/production/production-state.ts`; a stage that already
  succeeded is not repeated on retry (`stageSucceeded`).
- The voice stage (`voice-stage.service.ts`) never fails a job. It returns
  `completed | partial | unavailable | skipped | failed`, and `unavailable` means "render a silent
  video". `voice-retry.service.ts` regenerates audio only, leaving images untouched.
- `job.service.ts` marks a job `completed` only after `validateFinalVideo` (ffprobe) accepts the MP4.
  A file that exists but has no video stream, is truncated, or contradicts the requested
  orientation must fail the job.
- Visuals: each scene fetch is bounded by `VISUAL_SCENE_TIMEOUT_MS` (default 60s) and unresolved
  scenes fall back to `assets/bundled/images/gradient_*.jpg`, so an offline machine still renders.

## Settings

Resolution order is project → preset → studio defaults (`SettingsService.effective()`), stored in
`workspace/catalog/studio-settings.json`. Provider keys are encrypted in
`workspace/catalog/ai-providers.json` and must never be echoed in API responses, logs, or git.
