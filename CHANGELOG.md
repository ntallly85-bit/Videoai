# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Releases before 5.1.0 predate this file.

## [5.1.2] — 2026-12-08

### Fixed

- **The voiceover mux could encode forever.** The audio chain padded with an
  unbounded `apad` and relied on `-shortest` to stop a `-c:v copy` mux. On
  ffmpeg 7.0.2 (the `ffmpeg-static` build CI and users get by default) that
  combination never terminates: a 5-second clip was still encoding after six
  minutes at 128% CPU. The pad is now bounded to the known video length and
  every copy-mux carries an explicit `-t`. Verified end-to-end: the "1 channels
  (FL)" voiceover render finishes in 5.8s on the static build.

### Changed

- **CI no longer installs ffmpeg with apt.** ubuntu-26.04 ships without it and
  an unbounded `apt-get update` hung the render job for 25+ minutes. The job now
  uses the `ffmpeg-static` binary that `npm ci` already provides — the same
  zero-config path users get — and logs which binary it resolved. Step and job
  timeouts make any future stall fail in minutes instead of blocking review.

## [5.1.1] — 2026-12-08

Music and audio-path fixes found by running a real job with the network cut.
Every defect below was silent in the logs the product printed at the time.

### Fixed

- **Music trim was skipped on every run**: the pipeline normalises the bed to
  WAV, then asks for an `.mp3` target, and `trimAudio` used `-c copy`. The mp3
  muxer rejects a WAV stream ("Exactly one MP3 audio stream is required"), the
  stage logged a warning and continued, and the bed kept its full length.
  Trim and loop now pick the encoder from the output extension.
- **Short beds were never looped**: `aloop=...:size=0` looped zero samples, and
  the loop stage only ran below 80% of the target — so a 60s bed under a 75s
  video left the last 15 seconds silent. Looping now runs before trimming, uses
  `-stream_loop`, and triggers whenever the bed is shorter than the video.
- **Offline renders had no music**: `getOfflineMusic()` shipped with no caller.
  The offline fallback now attaches the bundled bed to the manifest, and the
  stock-music fallback chain prefers it over a synthesised placeholder.
- **Bundled beds were a single bare sine** (a 60s 220Hz tone under narration).
  They are now chord pads, and carry a `bedVersion` so existing installs
  regenerate instead of keeping the old tone.

### Added

- `assets/bundled/music/` — two 31s CC0 beds (procedural, no third-party
  rights) so the shipped pack matches what `bundledMusic()` advertises.
- Regression tests for trim/loop codec selection, loop-before-trim ordering,
  bed regeneration, offline music resolution and the music-bed render path.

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
