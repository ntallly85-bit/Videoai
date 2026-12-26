# Termux Setup

## Environment

- Termux (F-Droid build), aarch64, bionic libc.
- Node 26.x, npm 11.x.
- ffmpeg 8.1.2 and ffprobe 8.1.2 installed via `pkg install ffmpeg`.

## Required env vars

Add to `~/.bashrc`:

    export FFMPEG_BIN="$PREFIX/bin/ffmpeg"
    export FFPROBE_BIN="$PREFIX/bin/ffprobe"

Alternatively, `.env` in the project root (used by `dotenv/config`).

## Installation

Termux cannot install `ffmpeg-static` (no android-arm64 binary).
Use:

    npm install --no-audit --no-fund --ignore-scripts \
        --prefer-offline --registry=https://registry.npmmirror.com

Then link the shims:

    node scripts/link-media-shims.cjs

## Running

Foreground (interactive dev):

    npm run dev:termux

Background (stable, recommended):

    npm run serve:termux

Server: `http://localhost:3003` by default. Set `PORT` to an available port if needed.

## Known limitations on Termux

- Remotion (`@remotion/bundler`) requires Chromium + rspack.
  Both lack android-arm64 binaries. The shim disables them with a clear
  error (`REMOTION_DISABLED_ON_TERMUX`) but FFmpeg rendering works.
- Electron GUI is not used; the portal runs headless.
- Sharp is used only for image processing; works on Termux without
  native bindings beyond what was installed.

## Verification

    npm run verify:termux

Expected: `ALL CHECKS PASSED`.
