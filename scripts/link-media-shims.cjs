#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const repoRoot = path.resolve(__dirname, '..');

function log(m) { console.log('[link-media-shims] ' + m); }

function shimPackage(pkgName, indexRelPath, shimRelPath, marker) {
  const pkgDir = path.join(repoRoot, 'node_modules', pkgName);
  const target = path.join(pkgDir, indexRelPath);
  if (!fs.existsSync(target)) {
    log(pkgName + '/' + indexRelPath + ' not found; skipping');
    return false;
  }
  const orig = target + '.orig';
  const current = fs.readFileSync(target, 'utf8');
  if (current.includes(marker)) {
    log(pkgName + '/' + indexRelPath + ' already linked');
    return true;
  }
  if (!fs.existsSync(orig)) {
    fs.copyFileSync(target, orig);
    log('saved original ' + pkgName + '/' + indexRelPath + ' -> .orig');
  }
  let rel = path
    .relative(path.dirname(target), path.join(repoRoot, shimRelPath))
    .replace(/\\/g, '/');
  if (!rel.startsWith('.')) rel = './' + rel;
  fs.writeFileSync(
    target,
    '// shimmed by scripts/link-media-shims.cjs\n' +
    'module.exports = require(' + JSON.stringify(rel) + ');\n',
    'utf8'
  );
  log('linked ' + pkgName + '/' + indexRelPath + ' -> ' + shimRelPath);
  return true;
}

function linkFfprobeStatic() {
  shimPackage(
    'ffprobe-static',
    'index.js',
    'src/lib/ffprobe-static-shim.cjs',
    'ffprobe-static-shim'
  );
}

function linkFfmpegStatic() {
  // Same rationale as ffprobe: one canonical binary for every call site.
  // Exports a path string (ffmpeg-static's contract), not { path }.
  const pkgDir = path.join(repoRoot, 'node_modules', 'ffmpeg-static');
  const target = path.join(pkgDir, 'index.js');
  if (!fs.existsSync(target)) {
    log('ffmpeg-static/index.js not found; skipping');
    return false;
  }
  const marker = 'ffmpeg-static-shim';
  const current = fs.readFileSync(target, 'utf8');
  if (current.includes(marker)) {
    log('ffmpeg-static/index.js already linked');
    return true;
  }
  if (!fs.existsSync(target + '.orig')) {
    fs.copyFileSync(target, target + '.orig');
    log('saved original ffmpeg-static/index.js -> .orig');
  }
  let rel = path
    .relative(path.dirname(target), path.join(repoRoot, 'src/lib/ffmpeg-static-shim.cjs'))
    .replace(/\\/g, '/');
  if (!rel.startsWith('.')) rel = './' + rel;
  fs.writeFileSync(
    target,
    '// shimmed by scripts/link-media-shims.cjs (ffmpeg-static-shim)\n' +
    'module.exports = require(' + JSON.stringify(rel) + ');\n',
    'utf8'
  );
  log('linked ffmpeg-static/index.js -> src/lib/ffmpeg-static-shim.cjs');
  return true;
}

function linkRemotionBundler() {
  // Determine the true entry from package.json "main"; fallback to bundle.js
  const pkgDir = path.join(repoRoot, 'node_modules', '@remotion', 'bundler');
  const pkgJsonPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    log('@remotion/bundler not installed; skipping');
    return;
  }
  let mainRel = 'dist/bundle.js';
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    if (typeof pkg.main === 'string') {
      // Normalize: "dist/bundle.js" or "./dist/bundle.js"
      mainRel = pkg.main.replace(/^\.\//, '');
    }
  } catch { /* fallback already set */ }
  shimPackage(
    '@remotion/bundler',
    mainRel,
    'src/lib/remotion-bundler-shim.cjs',
    'remotion-bundler-shim'
  );
}

function main() {
  linkFfprobeStatic();
  linkFfmpegStatic();
  linkRemotionBundler();
  log('done');
}

main();
