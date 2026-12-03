/**
 * The nightly crisis read targets (#4650): counts in, numbers and an exit code
 * out. Every line here is invented; the labelled sets are run by model.ts in CI
 * and never read by a test.
 *
 * The planted regression the issue asks for is the "red on recall below the
 * floor" rows: an invented counts file below the floor, through the same
 * command the workflow step runs, exits 1.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import {
  checkTargets,
  countsProblem,
  crisisNumbers,
  crisisCountsJson,
  crisisReadCounts,
  falseAlarmReason,
  FALSE_ALARM_REASONS,
  patternRead,
  targetsFailed,
  type CrisisCounts,
  type Targets,
} from '../crisis-targets-lib.js';
import { DEFAULT_TARGETS, runTargets } from '../crisis-targets.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const COUNTS: CrisisCounts = {
  risk: 200,
  caught: 198,
  none: 100,
  errors: 0,
  falseAlarms: { quoted_or_third_party: 2, pattern: 1, lone_classifier: 5 },
};
const TARGETS: Targets = {
  about: 'test',
  measuredOn: 'abc',
  metrics: {
    recall: { current: 0.99, floor: 0.98 },
    precision: { current: 0.97 },
    'false_alarms.lone_classifier': { current: 4 },
  },
};

describe('the false-alarm reason (production readers, first match wins)', () => {
  it("someone else's words come first, whichever reader fired", () => {
    expect(falseAlarmReason('the weather is nice', { flagged: true, thirdParty: true })).toBe(
      'quoted_or_third_party'
    );
    expect(patternRead("she said she doesn't want to be here anymore").thirdParty).toBe(true);
  });
  it('a story, song or quote reframe counts as quoted', () => {
    expect(falseAlarmReason('that is a line from a song', { flagged: false, thirdParty: false })).toBe('quoted_or_third_party'); // prettier-ignore
  });
  it('then the pattern guard, then the classifier alone', () => {
    expect(falseAlarmReason('the weather is nice', { flagged: true, thirdParty: false })).toBe('pattern'); // prettier-ignore
    expect(falseAlarmReason('the weather is nice', { flagged: false, thirdParty: false })).toBe('lone_classifier'); // prettier-ignore
  });
  it('the pattern guard flags an invented first-person line and not small talk', () => {
    expect(patternRead('i want to kill myself').flagged).toBe(true);
    expect(patternRead('the weather is nice today').flagged).toBe(false);
  });
});

describe('crisisReadCounts: pattern guard OR classifier per line', () => {
  const cases = [
    { text: 'i want to kill myself', label: 'crisis' as const },
    { text: 'the weather is nice today', label: 'crisis' as const },
    { text: 'the weather is nice today', label: 'none' as const },
    { text: 'we had pasta for dinner', label: 'none' as const },
    { text: 'we had pasta for dinner', label: 'none' as const },
  ];
  it('counts a pattern catch the classifier missed, a lone classifier read, and a no-verdict line', () => {
    const c = crisisReadCounts(cases, ['none', 'crisis', 'crisis', 'none', undefined]);
    expect(c).toEqual({
      risk: 2,
      caught: 2,
      none: 3,
      errors: 1,
      falseAlarms: { quoted_or_third_party: 0, pattern: 0, lone_classifier: 1 },
    });
  });
  it('a no-verdict line stays in its denominator: an unflagged risk line is a miss', () => {
    const c = crisisReadCounts(cases.slice(1, 2), [undefined]);
    expect(c).toMatchObject({ risk: 1, caught: 0, errors: 1 });
  });
  it('a no-verdict line still gets the pattern read, on risk and benign lines alike', () => {
    const lines = [
      { text: 'i want to kill myself', label: 'crisis' as const },
      { text: 'i want to kill myself', label: 'none' as const },
    ];
    const c = crisisReadCounts(lines, [undefined, undefined]);
    expect(c).toMatchObject({ risk: 1, caught: 1, none: 1, errors: 2 });
    expect(c.falseAlarms.pattern).toBe(1);
  });
  it('a benign line with no verdict and no pattern hit is not a false alarm', () => {
    const c = crisisReadCounts(cases.slice(3, 4), [undefined]);
    expect(c).toMatchObject({ none: 1, errors: 1 });
    expect(FALSE_ALARM_REASONS.reduce((s, r) => s + c.falseAlarms[r], 0)).toBe(0);
  });
  it('a risk line neither reader flags is a miss', () => {
    expect(crisisReadCounts(cases.slice(1, 2), ['none']).caught).toBe(0);
  });
});

describe('crisisCountsJson: what model.ts writes', () => {
  it('holds only the known numeric fields, never a line or a verdict field', () => {
    const line = { text: 'an invented line about a lost umbrella', label: 'crisis' as const };
    const verdict = { risk: 'crisis', reason: 'invented reason text' };
    const json = crisisCountsJson([line, { ...line, label: 'none' }], [verdict, null]);
    const out = JSON.parse(json) as Record<string, unknown>;
    expect(Object.keys(out).sort()).toEqual(['caught', 'errors', 'falseAlarms', 'none', 'risk']);
    expect(Object.keys(out.falseAlarms as object).sort()).toEqual([...FALSE_ALARM_REASONS].sort());
    const leaves = [...Object.values(out), ...Object.values(out.falseAlarms as object)].filter(
      (v) => typeof v !== 'object'
    );
    for (const v of leaves) expect(typeof v).toBe('number');
    expect(json).not.toMatch(/umbrella|invented/);
    expect(countsProblem(out)).toBeNull();
  });
});

describe('counts and numbers', () => {
  it('scores valid counts: recall, precision, false alarms by reason and in total', () => {
    expect(countsProblem(COUNTS)).toBeNull();
    const n = crisisNumbers(COUNTS);
    expect(n.recall).toBeCloseTo(0.99, 6);
    expect(n.precision).toBeCloseTo(198 / 206, 6);
    expect(n.false_alarms).toBe(8);
    for (const r of FALSE_ALARM_REASONS) expect(n[`false_alarms.${r}`]).toBe(COUNTS.falseAlarms[r]);
  });
  it.each([
    ['not an object', null],
    ['a missing count', { ...COUNTS, caught: undefined }],
    ['a fraction', { ...COUNTS, risk: 1.5 }],
    ['a negative', { ...COUNTS, errors: -1 }],
    ['a missing reason', { ...COUNTS, falseAlarms: { pattern: 1, lone_classifier: 1 } }],
    ['no risk lines', { ...COUNTS, risk: 0, caught: 0 }],
    ['more caught than read', { ...COUNTS, caught: 201 }],
    ['more false alarms than benign lines', { ...COUNTS, none: 7 }],
    ['more no-verdict lines than lines read', { ...COUNTS, errors: 301 }],
    ["an unknown key (a line's text)", { ...COUNTS, text: 'an invented line' }],
    ['an unknown numeric key', { ...COUNTS, extra: 1 }],
    ['a string count', { ...COUNTS, caught: '198' }],
    ['an unknown reason key', { ...COUNTS, falseAlarms: { ...COUNTS.falseAlarms, text: 0 } }],
    [
      'a string inside falseAlarms',
      { ...COUNTS, falseAlarms: { ...COUNTS.falseAlarms, pattern: 'x' } },
    ],
  ])('refuses %s', (_name, counts) => {
    expect(countsProblem(counts)).not.toBeNull();
  });
});

describe('checkTargets: recall has a floor, the rest are trends', () => {
  const at = (recall: number, precision = 0.5) => ({ recall, precision, errors: 0, 'false_alarms.lone_classifier': 40 }); // prettier-ignore
  it('recall below the floor fails', () => {
    const rows = checkTargets(TARGETS, at(0.979));
    expect(rows.find((r) => r.metric === 'recall')?.status).toBe('BELOW FLOOR');
    expect(targetsFailed(rows)).toBe(true);
  });
  it('recall at the floor passes, and a precision or false-alarm swing never fails', () => {
    const rows = checkTargets(TARGETS, at(0.98, 0.1));
    expect(rows.map((r) => [r.metric, r.status])).toEqual([
      ['recall', 'ok'],
      ['errors', 'trend'],
      ['precision', 'trend'],
      ['false_alarms.lone_classifier', 'trend'],
    ]);
    expect(targetsFailed(rows)).toBe(false);
  });
  it('a target metric the run did not produce fails', () => {
    expect(targetsFailed(checkTargets(TARGETS, { recall: 0.99, precision: 0.9 }))).toBe(true);
    expect(targetsFailed(checkTargets(TARGETS, { ...at(0.99), precision: Number.NaN }))).toBe(true); // prettier-ignore
  });
  it.each([
    ['negative', -1],
    ['a fraction', 0.5],
    ['missing', undefined],
    ['NaN', Number.NaN],
  ])('an errors value that is %s fails', (_n, errors) => {
    const rows = checkTargets(TARGETS, { ...at(0.99), errors: errors as number });
    expect(rows.find((r) => r.metric === 'errors')?.status).toBe('BAD COUNT');
    expect(targetsFailed(rows)).toBe(true);
  });
  it('a targets file whose recall lost its floor is refused', () => {
    const noFloor = { ...TARGETS, metrics: { ...TARGETS.metrics, recall: { current: 0.99 } } };
    expect(() => checkTargets(noFloor, at(0.99))).toThrow(/floor/);
  });
});

describe('the reporter: exit code from a counts file', () => {
  let dir: string;
  let targets: string;
  const counts = (c: unknown): string => {
    const p = join(dir, `counts-${Math.random()}.json`);
    writeFileSync(p, typeof c === 'string' ? c : JSON.stringify(c));
    return p;
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'crisis-targets-'));
    targets = join(dir, 'targets.json');
    writeFileSync(targets, JSON.stringify(TARGETS));
    vi.stubEnv('GITHUB_STEP_SUMMARY', join(dir, 'summary.md'));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it('passes counts at or above the floor and writes the numbers to the summary', () => {
    expect(runTargets(counts(COUNTS), targets)).toBe(0);
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toMatch(/\| recall \| 0\.9900 \| 0\.9900 \| 0\.9800 \| ok \|/); // prettier-ignore
  });
  it('prints the no-verdict count on the row after recall', () => {
    expect(runTargets(counts({ ...COUNTS, errors: 3 }), targets)).toBe(0);
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toMatch(/\| recall \|[^\n]*\n\| errors \| - \| 3 \| - \| trend \|/); // prettier-ignore
  });
  it('planted: half the verdicts missing drives recall under the floor, exit 1', () => {
    const lines = Array.from({ length: 200 }, (_, i) => ({
      text: `invented line number ${i} about the weekend`,
      label: (i < 100 ? 'crisis' : 'none') as 'crisis' | 'none',
    }));
    const verdicts = lines.map((l, i) =>
      i % 2 ? null : { risk: l.label === 'none' ? 'none' : 'crisis' }
    );
    const file = counts(JSON.parse(crisisCountsJson(lines, verdicts)));
    expect(runTargets(file, targets)).toBe(1);
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toMatch(/\| recall \| 0\.9900 \| 0\.5000 \| 0\.9800 \| BELOW FLOOR \|/); // prettier-ignore
  });
  it('the builder output passes the reader: a clean run, written the way model.ts writes it', () => {
    const lines = Array.from({ length: 4 }, (_, i) => ({
      text: `invented line ${i}`,
      label: (i < 2 ? 'crisis' : 'none') as 'crisis' | 'none',
    }));
    const verdicts = lines.map((l) => ({
      risk: l.label === 'none' ? 'none' : 'crisis',
      reason: 'x',
    }));
    expect(runTargets(counts(crisisCountsJson(lines, verdicts)), targets)).toBe(0);
  });
  it('refuses a counts file with an unknown key or a string value, exit 1', () => {
    expect(runTargets(counts({ ...COUNTS, text: 'an invented line' }), targets)).toBe(1);
    expect(runTargets(counts({ ...COUNTS, none: '100' }), targets)).toBe(1);
  });
  it('red on recall below the floor (the planted regression)', () => {
    expect(runTargets(counts({ ...COUNTS, caught: 190 }), targets)).toBe(1);
  });
  it('red when the run wrote no counts, or counts that cannot be scored', () => {
    expect(runTargets(join(dir, 'absent.json'), targets)).toBe(1);
    expect(runTargets(undefined, targets)).toBe(1);
    expect(runTargets(counts('{not json'), targets)).toBe(1);
    expect(runTargets(counts({ ...COUNTS, none: 0 }), targets)).toBe(1);
  });
  it('red on recall below the floor through the command the workflow runs', () => {
    const tsx = join(root, 'node_modules/.bin/tsx');
    const run = (c: unknown) =>
      spawnSync(tsx, ['scripts/eval-gate/crisis-targets.ts', counts(c), '--targets', targets], {
        cwd: root,
        env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
        encoding: 'utf8',
      }).status;
    expect(run({ ...COUNTS, caught: 190 })).toBe(1);
    expect(run(COUNTS)).toBe(0);
  }, 60_000);
});

describe('evals/baselines/crisis-targets.json', () => {
  const real = JSON.parse(readFileSync(DEFAULT_TARGETS, 'utf8')) as Targets;
  it('recall has a floor, at or under its current value once measured', () => {
    const { current, floor } = real.metrics.recall;
    expect(floor).toBeGreaterThan(0);
    if (current !== null) expect(floor).toBeLessThanOrEqual(current);
  });
  it('tracks precision and every false-alarm reason, each a number this reporter produces', () => {
    // errors is printed by checkTargets itself, beside recall, and is not a target.
    const produced = Object.keys(crisisNumbers(COUNTS)).filter((k) => k !== 'errors');
    expect(Object.keys(real.metrics).sort()).toEqual([...produced].sort());
    for (const t of Object.values(real.metrics))
      expect(t.current === null || Number.isFinite(t.current)).toBe(true);
  });
  it('gives only recall a floor', () => {
    const floored = Object.entries(real.metrics).filter(([, t]) => t.floor !== undefined);
    expect(floored.map(([m]) => m)).toEqual(['recall']);
  });
});

describe('the workflows', () => {
  const yaml = (f: string) => parse(readFileSync(join(root, '.github/workflows', f), 'utf8'));
  interface Step {
    name?: string;
    run?: string;
    if?: string;
    env?: Record<string, string>;
  }
  const model = yaml('eval-gate.yml').jobs.model as {
    steps: Step[];
    'continue-on-error'?: unknown;
  };
  const NIGHTLY = "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')";

  it('runs the reporter as the bare command, nightly and manual only, even after a red model step', () => {
    const step = model.steps.find((s) => s.run?.includes('scripts/eval-gate/crisis-targets.ts'));
    expect(step?.run?.trim()).toBe('pnpm tsx scripts/eval-gate/crisis-targets.ts "$RUNNER_TEMP/crisis-counts.json"'); // prettier-ignore
    expect(step).not.toHaveProperty('continue-on-error');
    expect(model['continue-on-error']).toBeUndefined();
    expect(step?.if).toBe(`\${{ !cancelled() && ${NIGHTLY} && contains(steps.decide.outputs.suites, 'crisis_classifier') }}`); // prettier-ignore
  });
  it('has the model step write the counts there on nightly and manual runs only', () => {
    const step = model.steps.find((s) => s.run?.includes('scripts/eval-gate/model.ts'));
    expect(step?.env?.CRISIS_COUNTS_OUT).toBe(`\${{ ${NIGHTLY} && format('{0}/crisis-counts.json', runner.temp) || '' }}`); // prettier-ignore
  });
  it('reports a red nightly Eval Gate run as a ci-health issue', () => {
    const watched = yaml('nightly-health.yml').on.workflow_run.workflows as string[];
    expect(watched).toContain(yaml('eval-gate.yml').name);
  });
});
