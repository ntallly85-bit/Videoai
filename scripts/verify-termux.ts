import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { ffmpegPath, runFfmpeg } from '../src/lib/ffmpeg.js';
import { resolveFfprobeBinary } from '../src/lib/video-verifier.js';

interface Check { name: string; ok: boolean; detail: string; }
const checks: Check[] = [];
function record(name: string, fn: () => string) {
  try { checks.push({ name, ok: true, detail: fn() }); }
  catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    checks.push({ name, ok: false, detail });
  }
}

record('FFmpeg resolver and executable', () => {
  const binary = ffmpegPath();
  const version = execFileSync(binary, ['-version'], { encoding: 'utf8', timeout: 5000 }).split('\n')[0];
  return `${binary}: ${version}`;
});
record('FFprobe resolver and executable', () => {
  const binary = resolveFfprobeBinary();
  const version = execFileSync(binary, ['-version'], { encoding: 'utf8', timeout: 5000 }).split('\n')[0];
  return `${binary}: ${version}`;
});
for (const key of ['FFMPEG_BIN', 'FFPROBE_BIN']) {
  const configured = process.env[key]?.trim();
  if (!configured) continue;
  record(`${key} override exists`, () => {
    if (!fs.existsSync(configured)) throw new Error(`configured path does not exist: ${configured}`);
    return configured;
  });
}

for (const check of checks) {
  console.log(`  ${check.ok ? '✔' : '✖'} ${check.name}: ${check.detail.slice(0, 120)}`);
}

(async () => {
  let runnerOk = true;
  try {
    const result = await runFfmpeg(['-version']);
    console.log(`  ✔ runFfmpeg(): exit=${result.code}`);
  } catch (error: unknown) {
    console.log(`  ✖ runFfmpeg(): ${error instanceof Error ? error.message : String(error)}`);
    runnerOk = false;
  }
  const failed = checks.filter((check) => !check.ok).length + (runnerOk ? 0 : 1);
  console.log();
  console.log(failed === 0 ? 'ALL CHECKS PASSED' : `${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
