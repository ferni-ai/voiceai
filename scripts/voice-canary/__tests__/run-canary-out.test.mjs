// The probe's report must reach the sink as clean JSON even when a library logs to stdout.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { parseCliArgs } from '../canary-helpers.mjs';

const dir = mkdtempSync(join(tmpdir(), 'canary-out-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('run-canary --out', () => {
  it('parses --out', () => {
    expect(parseCliArgs(['--env', 'dev', '--out', '/tmp/r.json']).outPath).toBe('/tmp/r.json');
  });

  it('writes only the report to the file when stdout also carries library logs', () => {
    // Stands in for @livekit/rtc-node, which logs JSON lines to stdout.
    const noisy = join(dir, 'noisy.mjs');
    writeFileSync(noisy, `process.stdout.write('{"name":"lk-rtc","msg":"connecting"}\\n');\n`);
    const out = join(dir, 'report.json');
    const env = { ...process.env, LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '' };
    let stdout = '';
    try {
      stdout = execFileSync(
        process.execPath,
        [
          '--import',
          noisy,
          resolve('scripts/voice-canary/run-canary.mjs'),
          '--env',
          'dev',
          '--out',
          out,
        ],
        { env, encoding: 'utf8' }
      );
    } catch (err) {
      stdout = String(err.stdout ?? '');
    }
    expect(stdout).toContain('lk-rtc');
    const report = JSON.parse(readFileSync(out, 'utf8'));
    expect(report.env).toBe('dev');
  });
});
