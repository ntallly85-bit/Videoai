/**
 * remotion-bundler-shim.cjs
 *
 * @remotion/bundler pulls in @rspack/core -> @rspack/binding, which has no
 * binary for android-arm64 (Termux). Loading it fails at require-time.
 *
 * This shim lets the server boot on Termux by exposing the same module shape
 * but throwing a clear error only when bundle() is actually called. On any
 * other platform, it delegates to the real @remotion/bundler.
 */
'use strict';

const path = require('path');
// postinstall replaces @remotion/bundler's main entry with this shim and keeps
// the original beside it as `index.js.orig`. Loading `index.js` here would
// recurse back into the shim and expose an empty module on desktop/Linux.
const realBundler = path.join(
  __dirname, '..', '..', 'node_modules', '@remotion', 'bundler', 'dist', 'index.js.orig'
);
const isAndroid =
  process.platform === 'android' ||
  (process.env.PREFIX && String(process.env.PREFIX).includes('com.termux'));

function termuxError(what) {
  const err = new Error(
    '[remotion-bundler-shim] ' + what + ' is disabled on Termux. ' +
    'Remotion requires Chromium + rspack which are not supported on android-arm64. ' +
    'The FFmpeg render path is unaffected; use it for video output.'
  );
  err.code = 'REMOTION_DISABLED_ON_TERMUX';
  return err;
}

if (isAndroid) {
  module.exports = {
    bundle: async function bundle() { throw termuxError('bundle()'); },
    // Some call sites may probe these; expose no-ops.
    getBundledCode: async function getBundledCode() { throw termuxError('getBundledCode()'); },
    prepareServer: async function prepareServer() { throw termuxError('prepareServer()'); },
  };
} else {
  try {
    module.exports = require(realBundler);
  } catch (e) {
    module.exports = {
      bundle: async function bundle() {
        throw new Error('[remotion-bundler-shim] real @remotion/bundler failed to load: ' + e.message);
      },
    };
  }
}
