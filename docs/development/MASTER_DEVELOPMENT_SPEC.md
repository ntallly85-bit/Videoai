# Master Development Spec — Termux Port

> Project: `Automated-Video-Generator` (v5.0.0, upstream `itsPremkumar/Automated-Video-Generator`)
> Fork work: `feat/termux-cinematic-engine`
> Environment: Android / Termux (aarch64, bionic libc)

## 1. Goal

Run the existing Automated-Video-Generator on Termux without a desktop OS,
without Chromium, and without paid APIs. Preserve upstream behaviour on
supported platforms.

## 2. What we discovered

- The project is mature (v5.0.0). Motion engine (Ken Burns, Parallax,
  Punch-in, Shake, Speed-ramp) is implemented and wired in
  `src/agentic/plugins/motion/` and `src/agentic/orchestrator/render.ts`.
- ffmpeg and ffprobe are the only true blockers on Termux.
- Remotion (Chromium + rspack) cannot run on android-arm64; the FFmpeg
  render path is the working one on Termux.

## 3. Constraints

- Never delete existing functionality.
- Prefer shims over modifying upstream code.
- All new logic must be reversible by removing one folder or file.
- No paid APIs, no paid keys.
- Commit only after `tsc --noEmit` passes.

## 4. Current state

- Server boots and serves the portal UI on `http://localhost:3003` by default (`PORT` is configurable).
- `ffmpeg 8.1.2` and `ffprobe 8.1.2` (system binaries) are wired in.
- edge-tts runtime is detected.
- Remotion is disabled by shim on Termux; will resume on non-Android.

## 5. Non-goals

- Reimplementing the motion engine.
- Adding new video providers or TTS engines.
- Publishing to any platform.
