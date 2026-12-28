import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  accuracy,
  correctFor,
  parseChoice,
  predictionLine,
  questionFor,
  report,
  systemFor,
} from '../applied-tom/run.mjs';

const { scenarios } = JSON.parse(
  readFileSync(new URL('../applied-tom/fixtures/scenarios.json', import.meta.url), 'utf8')
);
const matching = scenarios.find((s) => !s.control);
const control = scenarios.find((s) => s.control);

describe('applied theory-of-mind eval', () => {
  it('every scenario is well formed: answers in range, a when and then on each pattern', () => {
    expect(scenarios.length).toBeGreaterThanOrEqual(10);
    for (const s of scenarios) {
      expect(s.behaviour.answer).toBeLessThan(s.behaviour.options.length);
      expect(s.judgment.best).toBeLessThan(s.judgment.options.length);
      for (const p of s.patterns) expect(p.when && p.then && p.statement).toBeTruthy();
    }
    expect(scenarios.some((s) => s.control)).toBe(true);
  });

  it('arms differ only in the note: none has none, traits no prediction, prediction only on a match', () => {
    const line = predictionLine(matching.patterns[0]);
    expect(systemFor('none', matching)).not.toContain('[HOW THEY ARE]');
    expect(systemFor('traits', matching)).toContain(matching.patterns[0].statement);
    expect(systemFor('traits', matching)).not.toContain(line);
    expect(systemFor('prediction', matching)).toContain(line);
    expect(systemFor('prediction', control)).not.toContain('one of their moments');
    expect(systemFor('misfire', control)).toContain('one of their moments');
  });

  it('asks with numbered options and reads the choice back', () => {
    expect(questionFor('behaviour', matching)).toContain(`1. ${matching.behaviour.options[1]}`);
    expect(questionFor('judgment', matching)).toContain(matching.remark);
    expect(parseChoice('{"choice": 2}')).toBe(2);
    expect(parseChoice('no idea')).toBeNull();
    expect(correctFor('judgment', matching)).toBe(matching.judgment.best);
  });

  it('accuracy is the share right, with a CI that brackets it, and report splits arms and groups', () => {
    const rows = [
      { id: 'a', arm: 'none', kind: 'behaviour', ok: true },
      { id: 'b', arm: 'none', kind: 'behaviour', ok: false },
      { id: 'c', arm: 'none', kind: 'behaviour', ok: true },
      { id: 'd', arm: 'none', kind: 'behaviour', ok: true, control: true },
    ];
    const a = accuracy(rows.slice(0, 3));
    expect(a.mean).toBeCloseTo(2 / 3);
    expect(a.lo).toBeLessThanOrEqual(a.mean);
    expect(a.hi).toBeGreaterThanOrEqual(a.mean);
    const r = report(rows);
    expect(r['none/behaviour/matching'].n).toBe(3);
    expect(r['none/behaviour/control'].mean).toBe(1);
    expect(r['traits/behaviour/matching'].n).toBe(0);
    // A failed call is counted, not scored as a wrong answer, and never silently dropped
    const withFail = report([
      ...rows,
      { id: 'e', arm: 'none', kind: 'behaviour', ok: false, error: 'x' },
    ]);
    expect(withFail['none/behaviour/matching']).toMatchObject({ n: 3, failed: 1 });
  });
});
