// ffprobe-static-shim.cjs
//
// The upstream `ffprobe-static` package (3.1.0) does not ship an ARM64 Linux
// binary and its index.js rejects `process.platform === 'android'` outright.
// On Termux we delegate to the system ffprobe installed by `pkg install ffmpeg`.
//
// Resolution order:
//   1) process.env.FFPROBE_BIN   (explicit override)
//   2) $PREFIX/bin/ffprobe        (Termux)
//   3) `ffprobe` from PATH
//   4) the binary bundled with the `ffprobe-static` package (normal desktop/server)
//
// Returns `{ path }` to stay drop-in compatible with ffprobe-static.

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

// `ffprobe-static` ships per-platform binaries under bin/<platform>/<arch>/.
// Resolving the package directory (not its entry point) avoids requiring the
// shimmed index again.
function bundledBinary() {
  try {
    const pkgJson = require.resolve('ffprobe-static/package.json');
    const bin = path.join(
      path.dirname(pkgJson),
      'bin',
      process.platform,
      process.arch,
      process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'
    );
    return firstExisting([bin]);
  } catch {
    return null;
  }
}

let resolved = null;

if (process.env.FFPROBE_BIN) {
  resolved = process.env.FFPROBE_BIN;
}

if (!resolved && process.env.PREFIX) {
  resolved = firstExisting([path.join(process.env.PREFIX, 'bin', 'ffprobe')]);
}

if (!resolved) {
  const envPath = (process.env.PATH || '').split(path.delimiter);
  const names = process.platform === 'win32' ? ['ffprobe.exe', 'ffprobe'] : ['ffprobe'];
  const candidates = [];
  for (const dir of envPath) for (const n of names) candidates.push(path.join(dir, n));
  resolved = firstExisting(candidates);
}

if (!resolved) {
  resolved = bundledBinary();
}

if (!resolved) {
  throw new Error(
    'ffprobe binary not found. On Termux: pkg install ffmpeg. ' +
    'Otherwise set FFPROBE_BIN to the ffprobe path.'
  );
}

module.exports = { path: resolved };
