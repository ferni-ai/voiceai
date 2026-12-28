/**
 * The tautology rows ratchet must count each kind of assertion that cannot fail, leave
 * assertions that can fail alone, never open a sealed path, fail a new site, pass a removed
 * one, and only ever lower the allowlist. Runs sitesIn() on snippets and measure() over a
 * throwaway tree laid out like the repo; the last row checks the repo itself, so the
 * "Run the scripts/ci ratchets" step fails a PR that adds one.
 */
import { spawnSync, type SpawnSyncReturns } from 'child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  isSealed,
  lowered,
  measure,
  problems,
  readAllowlist,
  regressions,
  sitesIn,
} from '../tautology-rows-ratchet.js';

let root: string | undefined;

function tree(files: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), 'tautology-ratchet-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

const kinds = (code: string): string[] =>
  sitesIn('src/a.test.ts', code).map((s) => `${s.kind}:${s.line}`);

const VACUOUS = "it('passes whatever', () => {\n  expect(true).toBe(true);\n});\n";
const REAL = "it('checks', () => {\n  expect(add(1, 2)).toBe(3);\n});\n";

describe('sitesIn: what it counts', () => {
  it('counts a literal that its matcher always passes', () => {
    const code = `it('a', () => {\n  expect(true).toBe(true);\n  expect(1).toBeTruthy();\n});`;
    expect(kinds(code)).toEqual(['literal:2', 'literal:3']);
  });

  it('reads .not: expect(true).not.toBe(false) cannot fail either', () => {
    expect(kinds(`it('a', () => {\n  expect(true).not.toBe(false);\n});`)).toEqual(['literal:2']);
  });

  it('counts inside it.each and test.skip rows', () => {
    const code = `it.each([1])('a %s', () => {\n  expect(2).toBe(2);\n});\ntest.skip('b', () => {\n  expect('x').toBeDefined();\n});`;
    expect(kinds(code)).toEqual(['literal:2', 'literal:5']);
  });

  it('counts a length or size checked against zero', () => {
    const code = `it('a', () => {\n  expect(list.length).toBeGreaterThanOrEqual(0);\n  expect(map.size).toBeGreaterThan(-1);\n});`;
    expect(kinds(code)).toEqual(['nonneg-length:2', 'nonneg-length:3']);
  });

  it('counts the comparison form, either way round', () => {
    const code = `it('a', () => {\n  expect(list.length >= 0).toBe(true);\n  expect(0 <= set.size).toBeTruthy();\n});`;
    expect(kinds(code)).toEqual(['nonneg-length:2', 'nonneg-length:3']);
  });

  it('counts typeof checked for being defined', () => {
    expect(kinds(`it('a', () => {\n  expect(typeof x).toBeDefined();\n});`)).toEqual([
      'typeof-defined:2',
    ]);
  });

  it('counts a row whose only assertion is in a catch, it.each rows included', () => {
    const row = `async () => {\n  try {\n    await run();\n  } catch (e) {\n    expect(e).toBeDefined();\n  }\n}`;
    const code = `it('a', ${row});\nit.each([1])('b %s', ${row});`;
    expect(kinds(code)).toEqual(['catch-only:1', 'catch-only:8']);
  });
});

describe('sitesIn: what it leaves alone', () => {
  it.each([
    ['a deliberate failure in a helper', `function never() {\n  expect(true).toBe(false);\n}`],
    [
      'a bound on a value that can be negative',
      `it('a', () => { expect(delta).toBeGreaterThanOrEqual(0); });`,
    ],
    [
      'an optional chain, which throws when undefined',
      `it('a', () => { expect(s?.items.length).toBeGreaterThanOrEqual(0); });`,
    ],
    ['a length checked for a real value', `it('a', () => { expect(list.length).toBe(2); });`],
    [
      'a literal with a matcher that would fail',
      `it('a', () => { expect(true).not.toBe(true); });`,
    ],
    [
      'a try that fails when nothing throws',
      `it('a', async () => { try { await run(); expect.fail('threw'); } catch (e) { expect(e).toBeDefined(); } });`,
    ],
    [
      'a try that throws when nothing throws',
      `it('a', async () => { try { await run(); throw new Error('no'); } catch (e) { expect(String(e)).toMatch(/x/); } });`,
    ],
    [
      'a catch with an assertion after it',
      `it('a', async () => { let err; try { await run(); } catch (e) { err = e; expect(e).toBeDefined(); } expect(err).toBeInstanceOf(Error); });`,
    ],
    [
      'a row that requires an assertion to run',
      `it('a', async () => { expect.hasAssertions(); try { await run(); } catch (e) { expect(e).toBeDefined(); } });`,
    ],
    ['a rejects assertion', `it('a', async () => { await expect(run()).rejects.toThrow('x'); });`],
  ])('%s', (_name, code) => {
    expect(kinds(code)).toEqual([]);
  });
});

describe('measure + regressions', () => {
  it('fails a new vacuous row in a file the allowlist does not have', () => {
    const r = tree({ 'src/a.test.ts': REAL + VACUOUS });
    const worse = regressions({}, measure(r));
    expect(worse).toHaveLength(1);
    expect(worse[0]).toContain('src/a.test.ts: 0 → 1');
    expect(worse[0]).toContain('src/a.test.ts:5 [literal] expect(true).toBe(true)');
  });

  it('fails one more site in an allowlisted file', () => {
    const r = tree({ 'src/a.test.ts': VACUOUS + VACUOUS });
    expect(regressions({ 'src/a.test.ts': 1 }, measure(r))).toEqual([
      expect.stringContaining('src/a.test.ts: 1 → 2'),
    ]);
  });

  it('passes a removed site, and --update lowers only that file', () => {
    const r = tree({ 'src/a.test.ts': VACUOUS, 'e2e/b.spec.ts': VACUOUS + VACUOUS });
    const allow = { 'src/a.test.ts': 2, 'e2e/b.spec.ts': 2 };
    const sites = measure(r);
    expect(regressions(allow, sites)).toEqual([]);
    expect(lowered(allow, sites)).toEqual({ 'src/a.test.ts': 1, 'e2e/b.spec.ts': 2 });
  });

  it('only lowers the allowlist: never raises a count or gains a file', () => {
    const r = tree({ 'src/a.test.ts': VACUOUS + VACUOUS, 'src/new.test.ts': VACUOUS });
    expect(lowered({ 'src/a.test.ts': 1 }, measure(r))).toEqual({ 'src/a.test.ts': 1 });
  });

  it('fails an allowlist raised above main, even with no new site', () => {
    const r = tree({ 'src/a.test.ts': VACUOUS });
    const sites = measure(r);
    const allow = { 'src/a.test.ts': 2 };
    expect(problems(allow, sites)).toEqual([]);
    expect(problems(allow, sites, { 'src/a.test.ts': 1 })).toEqual([
      expect.stringContaining('src/a.test.ts'),
    ]);
    expect(problems(allow, sites, { 'src/a.test.ts': 2 })).toEqual([]);
  });

  it('never opens a sealed path, and reads only test files', () => {
    const sealed = [
      'src/fixtures/b.test.ts',
      'src/blind-pairs.test.ts',
      'src/corpus/e.test.ts',
      'src/corpus-pairs.test.ts',
      'src/heldout/f.test.ts',
      'tests/held-out/g.test.ts',
      'src/sealed-set.test.ts',
      'scripts/voice-eval/c.test.ts',
      'scripts/crisis-eval/d.test.ts',
    ];
    const r = tree({
      'src/a.test.ts': VACUOUS,
      'src/helper.ts': VACUOUS,
      ...Object.fromEntries(sealed.map((f) => [f, VACUOUS])),
    });
    // Unreadable: reading any of these would throw, so measure() passing proves it skipped them.
    for (const f of sealed) chmodSync(join(r, f), 0o000);
    expect(measure(r).map((s) => s.file)).toEqual(['src/a.test.ts']);
    expect(isSealed('tests/held-out/x.test.ts')).toBe(true);
    expect(isSealed('src/tests/a.test.ts')).toBe(false);
  });
});

describe('the CLI', () => {
  // Points the main-allowlist read at a ref that doesn't exist, as on a CI run that didn't fetch main.
  function runWithMissingMain(ci: boolean): SpawnSyncReturns<string> {
    const env: NodeJS.ProcessEnv = { ...process.env, QUALITY_BASE: 'refs/heads/no-such-ref-zz' };
    delete env.GITHUB_ACTIONS;
    delete env.CI;
    if (ci) env.CI = '1';
    return spawnSync(
      process.execPath,
      ['--import', 'tsx', join(__dirname, '..', 'tautology-rows-ratchet.ts')],
      // spawnSync blocks the worker, so vitest's timeout can't stop a hung run.
      { env, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' }
    );
  }

  it('fails in CI when main is not fetched, so a raised allowlist cannot pass unseen', () => {
    const run = runWithMissingMain(true);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('refs/heads/no-such-ref-zz is not fetched');
  }, 90_000);

  it('passes outside CI when main is not fetched', () => {
    const run = runWithMissingMain(false);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('no allowlist on refs/heads/no-such-ref-zz yet');
  }, 90_000);
});

describe('the repo', () => {
  it('has no more assertions that cannot fail than the allowlist', () => {
    const allow = readAllowlist();
    expect(Object.keys(allow).length).toBeGreaterThan(0);
    expect(regressions(allow, measure())).toEqual([]);
  }, 60_000);
});
