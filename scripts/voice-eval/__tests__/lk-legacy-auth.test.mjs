// lk 3.0 (12-2026) refuses project keys unless LIVEKIT_LEGACY_AUTH=1, and `lk room list` then
// still exits 0. Every eval script that runs lk must export it before its first call.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const EVAL = join(dirname(fileURLToPath(import.meta.url)), '..');
const LK_CALL = /(?:^|[\s(])lk (?:agent|room|sip|token) /;
const scripts = readdirSync(EVAL, { recursive: true })
  .filter((f) => f.endsWith('.sh') && !f.startsWith('out/'))
  .map((name) => {
    const code = readFileSync(join(EVAL, name), 'utf8')
      .split('\n')
      .map((l) => (l.trim().startsWith('#') ? '' : l));
    return { name, code, firstCall: code.findIndex((l) => LK_CALL.test(l)) };
  })
  .filter((s) => s.firstCall >= 0);

describe('eval scripts that run lk', () => {
  it('finds the scripts it guards', () => {
    expect(scripts.map((s) => s.name)).toEqual(
      expect.arrayContaining(['capture-logs.sh', 'nightly/run-nightly.sh', 'record.sh', 'run.sh'])
    );
  });

  it.each(scripts)('$name exports LIVEKIT_LEGACY_AUTH before its first lk call', (s) => {
    const exported = s.code.indexOf('export LIVEKIT_LEGACY_AUTH=1');
    expect(exported).toBeGreaterThanOrEqual(0);
    expect(exported).toBeLessThan(s.firstCall);
  });
});
