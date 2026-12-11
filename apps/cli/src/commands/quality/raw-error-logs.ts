#!/usr/bin/env npx tsx
/**
 * Raw error logs: a log call may carry an error only through errorFields / errorSummary /
 * errorClass / errorStatus / errorFrames (src/utils/error-class.ts), never its text. An error
 * message can quote the caller (a store error its query, a reply error its prompt), so a log line
 * that passes it raw leaks the caller's words into the logs (#4949).
 *
 * Every log.<level>(...) call in src/ (test files and test folders excluded) is parsed with the
 * TypeScript parser; what counts as raw is decided in raw-error-scan.ts.
 *
 * Report-only for now (#5088): the sites are printed and the step passes. It fails only when the
 * built-in control below stops tripping, so a broken check can never read as a clean repo.
 *
 * usage:
 *   pnpm quality:raw-error-logs            report every raw site in src/ (CI)
 *   pnpm quality:raw-error-logs <files>    report these files only
 *
 * @module quality/raw-error-logs
 */
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { pathToFileURL } from 'url';
import { TEST_FILE } from './mock-paths.js';
import { scanSources } from './raw-error-scan.js';

const SOURCE = /^src\/.*\.ts$/;

/** Must-trip control: three raw shapes on lines 4, 7 and 15, and four safe ones that must pass. */
export const CONTROL = `function a() {
  try { x(); } catch (err) {
    const msg = \`failed: \${String(err)}\`;
    log.error(msg);
    const data: Record<string, unknown> = { n: 1 };
    data.error = (err as Error).message;
    log.warn(data, 'x');
    log.info({ count: errorCount }, 'counter');
    log.info(errorFields(err), 'safe');
  }
}
function b() { const msg = 'static'; log.info(msg); }
const p = go().catch((e) => { log.debug('x', errorFields(e)); return null; });
log.info({ p }, 'promise');
async function c() { const r = await call(); if (!r.success) log.warn({ reason: r.error }, 'fell back'); }
`;
export const CONTROL_RAW_LINES = [4, 7, 15];

/**
 * Runs the control (`controlText`, replaceable only so a test can show a broken check fails),
 * then reports `files` (repo paths under `root`). Returns the exit code.
 */
export function run(
  root: string,
  files: string[],
  log: (line: string) => void = console.log,
  controlText = CONTROL
): number {
  const control = scanSources({ 'control.ts': controlText })['control.ts']!;
  const lines = control.raw.map((s) => s.line).join(',');
  if (lines !== CONTROL_RAW_LINES.join(',') || control.calls !== 8) {
    log(
      `RAW ERROR LOGS: CONTROL FAILED: expected raw lines ${CONTROL_RAW_LINES.join(',')} of 8 calls, got ${lines || 'none'} of ${control.calls}. The check is broken.`
    );
    return 2;
  }
  const scans = scanSources(
    Object.fromEntries(files.map((f) => [f, readFileSync(resolve(root, f), 'utf8')]))
  );
  let calls = 0;
  let raw = 0;
  let allowed = 0;
  for (const [file, s] of Object.entries(scans)) {
    calls += s.calls;
    raw += s.raw.length;
    allowed += s.allowed.length;
    if (s.raw.length === 0 && s.allowed.length === 0) continue;
    log(`${file}: LOG CALLS ${s.calls} RAW ${s.raw.length} ALLOWED ${s.allowed.length}`);
    for (const r of s.raw) log(`  RAW ${file}:${r.line}: ${r.text}`);
    for (const a of s.allowed) log(`  ALLOWED ${file}:${a.line}: ${a.text} (${a.reason})`);
  }
  log(
    `RAW ERROR LOGS: control tripped (${lines}); files ${files.length}, log calls ${calls}, raw ${raw}, allowed ${allowed}. Report-only (#5088): raw sites do not fail this step yet.`
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = process.cwd();
  const args = process.argv.slice(2);
  const files = args.length
    ? args
    : execFileSync('git', ['ls-files', '-z', 'src'], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 1 << 28,
      })
        .split('\0')
        .filter((f) => SOURCE.test(f) && !f.endsWith('.d.ts') && !TEST_FILE.test(f));
  process.exit(run(root, files));
}
