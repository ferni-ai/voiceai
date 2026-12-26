/**
 * pr-doctor.ts names why a PR is red and the one next step, without a runner.
 */
import { describe, expect, it } from 'vitest';
import {
  diagnose,
  type Facts,
  type Failure,
  hint,
  judge,
  namedPaths,
  signatures,
  STALE_BEHIND,
  systemicSignatures,
} from '../pr-doctor';

const facts = (over: Partial<Facts> = {}): Facts => ({
  mergeableState: 'blocked',
  pending: 0,
  failures: [],
  touched: new Set(),
  mainChanged: new Set(),
  behindBy: 0,
  ...over,
});
const fail = (check: string, sigs: string[] = [], named: string[] = []): Failure => ({
  check,
  cancelled: false,
  signatures: sigs,
  named,
});

describe('signatures', () => {
  it('reads vitest, playwright, tsc, eslint, audit and ratchet failures', () => {
    const log = [
      ' FAIL  src/a/__tests__/a.test.ts > a > b',
      '  ✘  21 [desktop] › e2e/signed-in/b.spec.ts:10:1 › offline notice (11.5s)',
      'src/c.ts(4,2): error TS2345: Argument of type',
      '##[error]src/e.ts(1,1): error TS2614: Module has no exported member',
      '/home/runner/work/voiceai/voiceai/src/d.ts',
      '  12:3  error  Unexpected any  @typescript-eslint/no-explicit-any',
      '/home/runner/work/voiceai/voiceai/src/warn-only.ts',
      '  1:1  warning  Prefer const',
      '│ More info │ https://github.com/advisories/GHSA-wp8c-jm64-5g84 │',
      '❌ 1 regression(s):',
    ].join('\n');
    expect(signatures(log).sort()).toEqual(
      [
        'audit:GHSA-wp8c-jm64-5g84',
        'e2e/signed-in/b.spec.ts',
        'ratchet:regression',
        'src/a/__tests__/a.test.ts',
        'src/c.ts',
        'src/d.ts',
        'src/e.ts',
      ].sort()
    );
  });

  it("keeps a ratchet's own reason when the log names no file", () => {
    const log =
      '##[error]Process completed with exit code 1.\n❌ 1 new crisis reader(s) outside src/services/safety/:';
    expect(hint(log)).toBe('❌ 1 new crisis reader(s) outside src/services/safety/:');
    const d = diagnose(
      facts({ failures: [{ ...fail('Quality Gates (Blocking)'), hint: hint(log) }] })
    );
    expect(d.why).toEqual([
      'Quality Gates (Blocking): ❌ 1 new crisis reader(s) outside src/services/safety/:',
    ]);
  });

  it('collects the files an assertion names', () => {
    const log =
      'AssertionError: stale entries\n+   "src/services/x/slack.ts",\n⎯⎯⎯\nsrc/not-in-a-block.ts';
    expect(namedPaths(log)).toEqual(['src/services/x/slack.ts']);
  });
});

describe('judging one failure', () => {
  const sig = 'src/a/__tests__/a.test.ts';

  it('blames the PR when it changed the failing test', () => {
    expect(judge(sig, facts({ touched: new Set([sig]) }), new Set()).verdict).toBe('REAL_FAILURE');
  });

  it('blames the PR when the assertion names a file the PR changed', () => {
    const f = facts({ touched: new Set(['src/x.ts']), mainChanged: new Set([sig]) });
    expect(judge(sig, f, new Set(), ['src/x.ts']).verdict).toBe('REAL_FAILURE');
  });

  it('blames the old base when main changed the test since the merge base', () => {
    expect(judge(sig, facts({ mainChanged: new Set([sig]) }), new Set()).verdict).toBe('OUTDATED');
  });

  it('blames the old base when the same failure is on 3+ PRs that do not touch it', () => {
    expect(judge(sig, facts(), new Set([sig])).verdict).toBe('OUTDATED');
  });

  it('blames the old base when the branch is far behind and the PR did not touch it', () => {
    expect(judge(sig, facts({ behindBy: STALE_BEHIND }), new Set()).verdict).toBe('OUTDATED');
    expect(judge(sig, facts({ behindBy: STALE_BEHIND - 1 }), new Set()).verdict).toBe(
      'REAL_FAILURE'
    );
  });

  it('calls an advisory outdated only when main changed the lockfile and the PR did not', () => {
    const audit = 'audit:GHSA-wp8c-jm64-5g84';
    expect(
      judge(audit, facts({ mainChanged: new Set(['pnpm-lock.yaml']) }), new Set()).verdict
    ).toBe('OUTDATED');
    const both = facts({
      mainChanged: new Set(['pnpm-lock.yaml']),
      touched: new Set(['pnpm-lock.yaml']),
    });
    expect(judge(audit, both, new Set()).verdict).toBe('REAL_FAILURE');
  });

  it('gives the regenerate command for crisis-symbols drift', () => {
    const d = diagnose(
      facts({
        failures: [fail('Unit Tests (1/8)', ['scripts/ci/__tests__/crisis-symbols.test.ts'])],
      })
    );
    expect(d.verdict).toBe('REGENERATE');
    expect(d.command).toContain('crisis-symbols.ts --write');
  });
});

describe('the PR verdict', () => {
  it('is GREEN with no failures and PENDING while checks run', () => {
    expect(diagnose(facts()).verdict).toBe('GREEN');
    expect(diagnose(facts({ pending: 2 })).verdict).toBe('PENDING');
  });

  it('reports a conflict first', () => {
    expect(
      diagnose(facts({ mergeableState: 'dirty', failures: [fail('Lead Verified')] })).verdict
    ).toBe('CONFLICT');
  });

  it('separates process checks from code, and ignores the advisory and Copilot ones', () => {
    expect(diagnose(facts({ failures: [fail('Lead Verified')] })).verdict).toBe('AWAITING_VERIFY');
    expect(
      diagnose(facts({ failures: [fail('Lead Verified'), fail('Autonomy Lanes')] })).verdict
    ).toBe('AWAITING_APPROVAL');
    expect(
      diagnose(facts({ failures: [fail('copilot-pull-request-reviewer'), fail('duplicates')] }))
        .verdict
    ).toBe('GREEN');
  });

  it('lets the shard that names a cause speak for its summary job', () => {
    const f = facts({
      mainChanged: new Set(['src/a/__tests__/a.test.ts']),
      failures: [fail('Unit Tests'), fail('Unit Tests (3/8)', ['src/a/__tests__/a.test.ts'])],
    });
    expect(diagnose(f).verdict).toBe('OUTDATED');
  });

  it('treats a lone failure with no known cause as real, and a cancelled one as a rerun', () => {
    expect(diagnose(facts({ failures: [fail('Lint & Type Check')] })).verdict).toBe('REAL_FAILURE');
    const cancelled = { ...fail('Unit Tests (2/8)'), cancelled: true };
    expect(diagnose(facts({ failures: [cancelled, fail('Lead Verified')] })).verdict).toBe('RERUN');
  });

  it('reports the worst cause: a real failure outranks an outdated one', () => {
    const f = facts({
      touched: new Set(['src/b.ts']),
      mainChanged: new Set(['src/a/__tests__/a.test.ts']),
      failures: [
        fail('Unit Tests (1/8)', ['src/a/__tests__/a.test.ts']),
        fail('Lint & Type Check', ['src/b.ts']),
      ],
    });
    const d = diagnose(f);
    expect(d.verdict).toBe('REAL_FAILURE');
    expect(d.why).toEqual(['src/b.ts: changed by this PR']);
  });
});

describe('systemic failures', () => {
  it('needs 3 PRs that fail the same way without touching it', () => {
    const one = (touched: string[] = []): Facts =>
      facts({ touched: new Set(touched), failures: [fail('Unit Tests (1/8)', ['src/t.test.ts'])] });
    expect(systemicSignatures([one(), one(), one()])).toEqual(new Set(['src/t.test.ts']));
    expect(systemicSignatures([one(), one(), one(['src/t.test.ts'])])).toEqual(new Set());
  });
});
