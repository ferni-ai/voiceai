/**
 * Ways the parity check could say CLEAN when it shouldn't (review of #2556, round 1): an
 * allowlist hiding a missing key, a rolled-back boot read as the old one, voice ids and flags
 * nobody compared, a newer boot only partly logged, a boot older than the last secret change,
 * and junk input. Plus the CLI reading the whole log backlog, against a fake `lk`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BootCollector,
  compare,
  exitCode,
  newSealer,
  parseAllowlist,
  parseSecrets,
  snapshotOf,
  type Snapshot,
} from '../secrets-parity-lib.js';

const isFlag = (n: string) => n === 'X_FLAG';
const T0 = Date.parse('2026-10-23T09:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

function line(
  at: number,
  hash: string,
  flags: Record<string, string>,
  env: Record<string, string>,
  part = 1,
  parts = 1
) {
  const body = JSON.stringify({ part, parts, commit: 'c1', hash, flags, env });
  return `[${iso(at)}] [worker] EFFECTIVE_SETTINGS ${body}`;
}

function snap(
  label: string,
  names: string[],
  lines: string[],
  newest: number | null = T0 - 1000,
  seal = newSealer()
): Snapshot {
  const c = new BootCollector(isFlag, seal);
  lines.forEach((l) => c.add(l));
  return snapshotOf(label, { names, newest }, c.result());
}

const NONE = parseAllowlist('{"keys":{}}', [], isFlag);
const KEYS = parseAllowlist(JSON.stringify({ keys: { '*_API_KEY': 'per project' } }), [], isFlag);

describe('the allowlist never hides a missing key', () => {
  it('reports an allowlisted key that is only on dev as drift', () => {
    const seal = newSealer();
    const dev = snap(
      'dev',
      ['CARTESIA_API_KEY'],
      [line(T0, 'h', {}, { CARTESIA_API_KEY: '<set>' })],
      T0 - 1,
      seal
    );
    const prod = snap(
      'prod',
      [],
      [line(T0, 'h', {}, { CARTESIA_API_KEY: '<unset>' })],
      T0 - 1,
      seal
    );
    const rows = compare(dev, prod, KEYS, isFlag);
    expect(rows).toMatchObject([
      { name: 'CARTESIA_API_KEY', status: 'only-dev', allowlisted: false },
    ]);
    expect(exitCode(rows, dev, prod)).toBe(1);
  });

  it('accepts a key on one side only when onlyOn lists it for that side', () => {
    const allow = parseAllowlist(
      JSON.stringify({ keys: {}, onlyOn: { dev: { DEV_DEBUG_KEY: 'dev tooling' } } }),
      [],
      isFlag
    );
    const dev = snap('dev', ['DEV_DEBUG_KEY'], [line(T0, 'h', {}, {})]);
    const prod = snap('prod', [], [line(T0, 'h', {}, {})]);
    expect(exitCode(compare(dev, prod, allow, isFlag), dev, prod)).toBe(0);
    expect(exitCode(compare(prod, dev, allow, isFlag), prod, dev)).toBe(1); // listed for dev, not prod
  });

  it('reports <set> on one side and <unset> on the other as drift, allowlisted or not', () => {
    const seal = newSealer();
    const dev = snap(
      'dev',
      ['OPENAI_API_KEY'],
      [line(T0, 'h', {}, { OPENAI_API_KEY: '<set>' })],
      T0 - 1,
      seal
    );
    const prod = snap(
      'prod',
      ['OPENAI_API_KEY'],
      [line(T0, 'h', {}, { OPENAI_API_KEY: '<unset>' })],
      T0 - 1,
      seal
    );
    const rows = compare(dev, prod, KEYS, isFlag);
    expect(rows).toMatchObject([
      { name: 'OPENAI_API_KEY', status: 'presence', allowlisted: false },
    ]);
    expect(exitCode(rows, dev, prod)).toBe(1);
  });
});

describe('the latest boot wins', () => {
  it('sees a rollback to earlier settings (A, B, then A again)', () => {
    const seal = newSealer();
    const prod = snap(
      'prod',
      ['X_FLAG'],
      [
        line(T0, 'hA', { X_FLAG: 'on' }, {}),
        line(T0 + 1000, 'hB', { X_FLAG: 'off' }, {}),
        line(T0 + 2000, 'hA', { X_FLAG: 'on' }, {}),
      ],
      T0 - 1,
      seal
    );
    const dev = snap('dev', ['X_FLAG'], [line(T0, 'hB', { X_FLAG: 'off' }, {})], T0 - 1, seal);
    const rows = compare(dev, prod, NONE, isFlag);
    expect(rows).toMatchObject([
      { name: 'X_FLAG', status: 'differs', states: { dev: 'off', prod: 'on' } },
    ]);
  });

  it('ignores a second instance of the same boot logging alongside the first', () => {
    const prod = snap(
      'prod',
      ['X_FLAG'],
      [
        line(T0, 'hA', { X_FLAG: 'on' }, {}, 1, 2),
        line(T0, 'hA', { X_FLAG: 'on' }, {}, 1, 2),
        line(T0, 'hA', {}, {}, 2, 2),
        line(T0, 'hA', {}, {}, 2, 2),
      ]
    );
    expect(prod.problems).toEqual([]);
    expect(prod.values.get('X_FLAG')).toMatchObject({ state: 'on' });
  });

  it('cannot verify when a newer boot is only partly logged', () => {
    const prod = snap(
      'prod',
      ['X_FLAG'],
      [
        line(T0, 'hA', { X_FLAG: 'on' }, {}, 1, 2),
        line(T0, 'hA', {}, {}, 2, 2),
        line(T0 + 5000, 'hB', { X_FLAG: 'off' }, {}, 1, 2),
      ]
    );
    expect(prod.problems.join()).toMatch(/newer boot .*partly/);
    expect(exitCode([], prod, prod)).toBe(2);
  });

  it('cannot verify when the boot is older than the latest secret change', () => {
    const prod = snap('prod', ['X_FLAG'], [line(T0, 'hA', { X_FLAG: 'on' }, {})], T0 + 60_000);
    expect(prod.problems.join()).toMatch(/older than the latest secret change/);
    expect(exitCode([], prod, prod)).toBe(2);
  });

  it('cannot verify a boot line without a timestamp', () => {
    const untimed = `EFFECTIVE_SETTINGS ${JSON.stringify({ part: 1, parts: 1, commit: 'c', hash: 'h', flags: {}, env: {} })}`;
    expect(snap('prod', [], [untimed]).problems.join()).toMatch(/boot time unknown/);
  });
});

describe('voice ids and flags must be compared', () => {
  it.each([['SAGE_VOICE_ID'], ['X_FLAG']])(
    'cannot verify %s when it is set on both but in neither boot log',
    (name) => {
      const dev = snap('dev', [name], [line(T0, 'h', {}, {})]);
      const prod = snap('prod', [name], [line(T0, 'h2', {}, {})]);
      const rows = compare(dev, prod, NONE, isFlag);
      expect(rows).toMatchObject([{ name, status: 'unread', guarded: true }]);
      expect(exitCode(rows, dev, prod)).toBe(2);
    }
  );

  it('still lets an ordinary unread key pass', () => {
    const dev = snap('dev', ['OLD_KNOB'], [line(T0, 'h', {}, {})]);
    expect(exitCode(compare(dev, dev, NONE, isFlag), dev, dev)).toBe(0);
  });
});

describe('junk input', () => {
  it('does not crash on an EFFECTIVE_SETTINGS null line', () => {
    expect(() =>
      snap('dev', [], ['[2026-10-23T09:00:00.000Z] EFFECTIVE_SETTINGS null'])
    ).not.toThrow();
  });

  it('rejects a broken allowlist without echoing it', () => {
    expect(() => parseAllowlist('{"keys": {"SECRETISH_zq7Kx2', [], isFlag)).toThrow(
      /^allowlist is not valid JSON$/
    );
  });

  it('reads the newest updatedAt from lk agent secrets', () => {
    const json = JSON.stringify({
      secrets: [
        { name: 'A', updatedAt: iso(T0) },
        { name: 'B', updatedAt: iso(T0 + 5) },
      ],
    });
    expect(parseSecrets(json)).toEqual({ names: ['A', 'B'], newest: T0 + 5 });
  });
});

describe('the CLI reads the whole log backlog', () => {
  it('uses a boot logged after a long run of other lines, not the first one it saw', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-lk-'));
    const secrets = JSON.stringify({ secrets: [{ name: 'ARC_INSIGHT_ONCE', updatedAt: iso(T0) }] });
    const boot = (at: number, h: string, v: string) =>
      `[${iso(at)}] EFFECTIVE_SETTINGS ${JSON.stringify({ part: 1, parts: 1, commit: 'c1', hash: h, flags: { ARC_INSIGHT_ONCE: v }, env: {} })}`;
    // `lk agent logs`: boot A, 4.5 s of other lines, boot B, then a quiet live tail.
    writeFileSync(
      join(dir, 'lk'),
      [
        '#!/bin/sh',
        `if [ "$2" = secrets ]; then echo '${secrets}'; exit 0; fi`,
        `echo '${boot(T0 + 1000, 'hA', 'off')}'`,
        'i=0; while [ $i -lt 18 ]; do echo "noise $i"; sleep 0.25; i=$((i+1)); done',
        `if [ "$4" = dev-p ]; then echo '${boot(T0 + 2000, 'hB', 'on')}'; fi`,
        'sleep 30',
      ].join('\n')
    );
    chmodSync(join(dir, 'lk'), 0o755);
    const script = fileURLToPath(new URL('../secrets-parity.ts', import.meta.url));
    let out = '';
    try {
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          script,
          '--dev-project',
          'dev-p',
          '--dev-config',
          'x',
          '--prod-project',
          'prod-p',
          '--prod-config',
          'y',
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
    } catch (err) {
      out = (err as { stdout: string }).stdout;
    }
    expect(out).toContain('Values differ (1): ARC_INSIGHT_ONCE (dev=on prod=off)');
  }, 30_000);
});

describe('lk 3.0 and the project keys', () => {
  it('sets LIVEKIT_LEGACY_AUTH for both the secrets and the logs call', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-parity-auth-'));
    const calls = join(dir, 'calls');
    writeFileSync(
      join(dir, 'lk'),
      `#!/bin/sh\necho "$2 legacy=$LIVEKIT_LEGACY_AUTH" >> '${calls}'\necho '{"secrets":[]}'\n`
    );
    chmodSync(join(dir, 'lk'), 0o755);
    const script = fileURLToPath(new URL('../secrets-parity.ts', import.meta.url));
    const targets = ['--dev-project', 'd', '--dev-config', 'x', '--prod-project', 'p'];
    targets.push('--prod-config', 'y', '--log-timeout', '5');
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
    delete env.LIVEKIT_LEGACY_AUTH;
    // The fake lk logs no boot line, so the check itself can't pass; only the calls matter here.
    spawnSync(process.execPath, ['--import', 'tsx', script, ...targets], { env, timeout: 25_000 });
    const seen = new Set(readFileSync(calls, 'utf8').trim().split('\n'));
    expect(seen).toEqual(new Set(['secrets legacy=1', 'logs legacy=1']));
  }, 30_000);
});

describe('a hung lk cannot hold the nightly', () => {
  it('gives up on lk agent secrets at the log timeout and cannot verify', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-parity-hang-'));
    writeFileSync(join(dir, 'lk'), '#!/bin/sh\nexec sleep 60\n'); // never answers
    chmodSync(join(dir, 'lk'), 0o755);
    const script = fileURLToPath(new URL('../secrets-parity.ts', import.meta.url));
    const t0 = Date.now();
    let status = 0;
    let err = '';
    try {
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          script,
          '--dev-project',
          'dev-p',
          '--dev-config',
          'x',
          '--prod-project',
          'prod-p',
          '--prod-config',
          'y',
          '--log-timeout',
          '1',
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 25_000,
        }
      );
    } catch (e) {
      ({ status, stderr: err } = e as { status: number; stderr: string });
    }
    expect(status).toBe(2);
    expect(err).toMatch(/lk agent secrets failed for (dev|prod)/);
    expect(Date.now() - t0).toBeLessThan(20_000);
  }, 30_000);
});

describe('--log-timeout must be a number of seconds above 0', () => {
  const script = fileURLToPath(new URL('../secrets-parity.ts', import.meta.url));

  /** Runs the CLI with one timeout argument against a fake lk that records each call, then hangs. */
  function runWith(arg: string) {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-parity-arg-'));
    const calls = join(dir, 'calls');
    writeFileSync(join(dir, 'lk'), `#!/bin/sh\necho "$1 $2" >> '${calls}'\nexec sleep 60\n`);
    chmodSync(join(dir, 'lk'), 0o755);
    const targets = ['--dev-project', 'dev-p', '--dev-config', 'x'];
    targets.push('--prod-project', 'prod-p', '--prod-config', 'y');
    let status: number | null = 0;
    let stderr = '';
    try {
      execFileSync(process.execPath, ['--import', 'tsx', script, ...targets, arg], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 8_000,
      });
    } catch (e) {
      ({ status, stderr } = e as { status: number | null; stderr: string });
    }
    return { status, stderr, lkCalled: existsSync(calls) };
  }

  it.each(['--log-timeout=0', '--log-timeout=-1', '--log-timeout=abc'])(
    '%s is a usage error before any lk call',
    (arg) => {
      const r = runWith(arg);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/--log-timeout takes a number of seconds above 0/);
      expect(r.lkCalled).toBe(false);
    },
    15_000
  );

  it('control: --log-timeout=1 still calls lk and gives up at the timeout', () => {
    const r = runWith('--log-timeout=1');
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/lk agent secrets failed for (dev|prod)/);
    expect(r.lkCalled).toBe(true);
  }, 15_000);
});

describe('round 2: fail closed on missing times and rolling restarts', () => {
  it('cannot verify when the agent has secrets but lk gives no updatedAt', () => {
    const fresh = snap('prod', ['X_FLAG'], [line(T0, 'hA', { X_FLAG: 'on' }, {})]);
    expect(exitCode([], fresh, fresh)).toBe(0); // the same boot with a time is trusted
    const prod = snap('prod', ['X_FLAG'], [line(T0, 'hA', { X_FLAG: 'on' }, {})], null);
    expect(prod.problems.join()).toMatch(/no updatedAt/);
    expect(exitCode([], prod, prod)).toBe(2);
  });

  it('gives no newest time when any one secret lacks updatedAt', () => {
    const json = JSON.stringify({
      secrets: [{ name: 'A', updatedAt: iso(T0) }, { name: 'B' }, { name: 'C', updatedAt: 'x' }],
    });
    expect(parseSecrets(json)).toEqual({ names: ['A', 'B', 'C'], newest: null });
  });

  it('needs no updatedAt from an agent with no secrets', () => {
    const empty = snap('prod', [], [line(T0, 'hA', {}, {})], null);
    expect(empty.problems).toEqual([]);
  });

  it('the CLI says CANNOT VERIFY, not CLEAN, when lk gives no updatedAt', () => {
    const script = fileURLToPath(new URL('../secrets-parity.ts', import.meta.url));
    const run = (secret: Record<string, string>) => {
      const dir = mkdtempSync(join(tmpdir(), 'secrets-parity-fresh-'));
      for (const side of ['dev', 'prod']) {
        writeFileSync(join(dir, `${side}.secrets.json`), JSON.stringify({ secrets: [secret] }));
        writeFileSync(join(dir, `${side}.logs.txt`), line(T0, 'h', {}, { SOME_KNOB: '<set>' }));
      }
      writeFileSync(join(dir, 'allow.json'), '{"keys":{"SOME_KNOB":"hidden in the log"}}');
      const args = ['--import', 'tsx', script, '--fixtures', dir];
      try {
        const out = execFileSync(
          process.execPath,
          [...args, '--allowlist', join(dir, 'allow.json')],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
        );
        return { status: 0, out };
      } catch (err) {
        const e = err as { status: number; stdout: string };
        return { status: e.status, out: e.stdout };
      }
    };
    const dated = run({ name: 'SOME_KNOB', updatedAt: iso(T0 - 1000) });
    expect(dated).toMatchObject({ status: 0 });
    expect(dated.out).toContain('Result: CLEAN (exit 0)');
    const undated = run({ name: 'SOME_KNOB' });
    expect(undated.status).toBe(2);
    expect(undated.out).toContain('no updatedAt');
    expect(undated.out).toContain('Result: CANNOT VERIFY (exit 2)');
  }, 30_000);

  it('cannot verify while two boots with different settings log at once', () => {
    const prod = snap(
      'prod',
      ['X_FLAG'],
      [
        line(T0, 'hA', { X_FLAG: 'on' }, {}, 1, 2),
        line(T0 + 200, 'hB', { X_FLAG: 'off' }, {}, 1, 2),
        line(T0 + 300, 'hA', {}, {}, 2, 2),
        line(T0 + 400, 'hB', {}, {}, 2, 2),
      ]
    );
    expect(prod.problems.join()).toMatch(/two boots/);
    expect(exitCode([], prod, prod)).toBe(2);
  });

  it('trusts a boot that came well after the one before it', () => {
    const prod = snap(
      'prod',
      ['X_FLAG'],
      [line(T0, 'hA', { X_FLAG: 'on' }, {}), line(T0 + 3_600_000, 'hB', { X_FLAG: 'off' }, {})]
    );
    expect(prod.problems).toEqual([]);
  });
});
