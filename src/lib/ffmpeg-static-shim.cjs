// ffmpeg-static-shim.cjs
//
// The bundled `ffmpeg-static` build is a minimal static binary: it has no
// libfreetype/libass, so `drawtext`, `subtitles` and `ass` filters are missing.
// Any module that imports `ffmpeg-static` directly (brand burn-in, captions,
// overlays) therefore fails with "No such filter: 'drawtext'" on a clean
// install, even though a full-featured system ffmpeg is available.
//
// This shim mirrors the canonical resolver in `src/lib/ffmpeg.ts` so every
// call site gets the same binary, without editing dozens of modules.
//
// Resolution order:
//   1) process.env.FFMPEG_BIN     (explicit override)
//   2) $PREFIX/bin/ffmpeg          (Termux)
//   3) `ffmpeg` from PATH          (full-featured system build)
//   4) the binary bundled with `ffmpeg-static` (zero-config fallback)
//
// Exports the path string, matching ffmpeg-static's own contract.

'use strict';

const fs = require('fs');
const path = require('path');

function firstExisting(candidates) {
  for (const p of candidates) {
    if (!p) continue;
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function bundledBinary() {
  try {
    const pkgJson = require.resolve('ffmpeg-static/package.json');
    const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    return firstExisting([path.join(path.dirname(pkgJson), exe)]);
  } catch {
    return null;
  }
}

let resolved = null;

if (process.env.FFMPEG_BIN) {
  resolved = process.env.FFMPEG_BIN;
}

if (!resolved && process.env.PREFIX) {
  resolved = firstExisting([path.join(process.env.PREFIX, 'bin', 'ffmpeg')]);
}

if (!resolved) {
  const envPath = (process.env.PATH || '').split(path.delimiter);
  const names = process.platform === 'win32' ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg'];
  const candidates = [];
  for (const dir of envPath) for (const n of names) candidates.push(path.join(dir, n));
  resolved = firstExisting(candidates);
}

if (!resolved) {
  resolved = bundledBinary();
}

if (!resolved) {
  throw new Error('ffmpeg binary not found (set FFMPEG_BIN or install ffmpeg)');
}

module.exports = resolved;
