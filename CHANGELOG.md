# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Releases before 5.1.0 predate this file.

## [5.1.0] — 2026-12-08

The release that makes the pipeline produce video on a clean Linux machine.
Every fix below was found by running the product end-to-end; the unit suite was
green while the product was broken.

### Added

- **Offline render E2E suite** (`tests/agentic/e2e/bundled-render.test.ts`), wired
  into `npm run test:render` and a new `render-e2e` CI job. It renders from the
  bundled media pack with no network and no API keys.
- **Partial-visual backfill**: a scene with no visual candidate is bound to a
  bundled asset before verification, instead of aborting the whole job. The
  decision report keeps `source: bundled-offline` for those scenes.
- `src/lib/ffmpeg-static-shim.cjs`: single resolution point for every
  `ffmpeg-static` consumer (`FFMPEG_BIN` → `$PREFIX/bin` → `PATH` → bundled).
- Four CC0 1920×1080 gradient stills in `assets/bundled/images/`.
- `EXECUTION_PROGRESS.md` and the `project-intelligence/` engineering memory.

### Fixed

- **No video on ffmpeg 7.1+**: the silent-voiceover fallback wrote a WAV tagged
  `1 channels (FL)`, which the AAC encoder refuses (`Conversion failed!`). The
  fallback now uses `cl=mono`, and every mix chain pins
  `aformat=channel_layouts=mono|stereo`.
- **Captions and brand text never rendered**: the bundled `ffmpeg-static` build
  ships without `libfreetype`/`libass`, so `drawtext` was missing. The shim now
  prefers a full-featured system binary.
- **Hard failure without a global ffprobe**: the `ffprobe-static` shim ignored
  the bundled binary.
- **Offline mode reported unavailable** although six bundled videos existed.
- **Bundled image pack missing from git**: a generic `images/` ignore rule
  excluded it; negation rules added.
- **Path traversal guard was host-dependent**: `getViewFile` treated `C:\...` as
  a relative path on POSIX.
- `doctor` now detects `edge-tts` via `EDGE_TTS_PATH` or `PATH`.
- `compose-regression` no longer picks `ffprobe.exe` on Linux.
- `render-cleanup` no longer produces an empty file on ffmpeg 7.1 (bounded by
  frame count instead of `-t` after a PTS shift).

### Changed

- PowerShell-only async-runner tests skip off Windows.

### Known issues

- `Dependency Review` fails on every branch until the repository's dependency
  graph is enabled (Settings → Code security).
- A single scene can still fall back to bundled media when a stock provider is
  slow; the fallback ratio is visible in the decision report.

[5.1.0]: https://github.com/ntallly85-bit/Videoai/releases/tag/v5.1.0
