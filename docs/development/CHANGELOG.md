# Changelog

## 2026-12-07 — Termux media foundation

### Added

- `src/lib/ffprobe-static-shim.cjs` — routes ffprobe-static to system ffprobe.
- `src/lib/remotion-bundler-shim.cjs` — disables Remotion on Termux cleanly.
- `scripts/link-media-shims.cjs` — postinstall linker for both shims.
- `scripts/verify-termux.ts` — end-to-end media check.
- `npm run serve:termux` — background server (no `tsx watch`).
- `npm run verify:termux` — media verification.

### Changed

- `src/lib/ffmpeg.ts` — `ffmpegPath()` prefers `FFMPEG_BIN`, then system
  paths, then bundled binary.
- `package.json` — added `postinstall`, `dev:termux`, `serve:termux`,
  `verify:termux`.

### Fixed

- npm install via npmmirror.com (registry.npmjs.org is unreliable from
  this network).

### Known issues

- Remotion bundling disabled on Termux (no android-arm64 rspack/Chromium).
- FFmpeg-based rendering is the working path on Termux.
