import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface Check { name: string; ok: boolean; detail: string; }
const checks: Check[] = [];
function record(name: string, fn: () => string) {
  try { checks.push({ name, ok: true, detail: fn() }); }
  catch (e: any) { checks.push({ name, ok: false, detail: e?.message ?? String(e) }); }
}

record('FFMPEG_BIN env resolves', () => {
  const p = process.env.FFMPEG_BIN;
  if (!p || !fs.existsSync(p)) throw new Error(`not set or missing: ${p}`);
  return p;
});
record('FFPROBE_BIN env resolves', () => {
  const p = process.env.FFPROBE_BIN;
  if (!p || !fs.existsSync(p)) throw new Error(`not set or missing: ${p}`);
  return p;
});
record("require('ffmpeg-static')", () => String(require('ffmpeg-static')));
record("require('ffprobe-static').path", () => {
  const m = require('ffprobe-static');
  if (!m?.path) throw new Error('missing .path');
  return String(m.path);
});
record('ffmpeg -version runs', () => {
  const p = require('ffmpeg-static') as string;
  return execFileSync(p, ['-version'], { encoding: 'utf8', timeout: 5000 }).split('\n')[0];
});
record('ffprobe -version runs', () => {
  const m = require('ffprobe-static');
  return execFileSync(m.path, ['-version'], { encoding: 'utf8', timeout: 5000 }).split('\n')[0];
});

for (const c of checks) {
  console.log(`  ${c.ok ? '✔' : '✖'} ${c.name}: ${c.detail.slice(0, 90)}`);
}

(async () => {
  let rfOk = true;
  try {
    const mod: any = await import(path.resolve(process.cwd(), 'src/lib/ffmpeg.ts'));
    const r = await mod.runFfmpeg(['-version']);
    console.log(`  ✔ runFfmpeg(): exit=${r.code}`);
  } catch (e: any) {
    console.log(`  ✖ runFfmpeg(): ${e?.message ?? e}`);
    rfOk = false;
  }
  const failed = checks.filter(c => !c.ok).length + (rfOk ? 0 : 1);
  console.log();
  console.log(failed === 0 ? 'ALL CHECKS PASSED' : `${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
