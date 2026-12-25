// arm-report.mjs: the off vs on table the nightly appends when NIGHTLY_ARM_FLAGS is set.
import { describe, expect, it } from 'vitest';
import { pairedCompare } from '../../paired.mjs';
import { appliedCount, armReport } from '../arm-report.mjs';

/** Scenario s<i> scores level i; the on arm adds `shift` to thought and nothing to empathy. */
function arms(scenarios, shift) {
  const call = (s, d) => ({ scenario: `s${s}`, values: { 'judge:thought': 2 + s * 0.1 + d, 'judge:empathy': 3 + s * 0.1, 'pred:x': 1 } }); // prettier-ignore
  const ids = Array.from({ length: scenarios }, (_, i) => i);
  return [ids.map((s) => call(s, 0)), ids.map((s) => call(s, shift + (s % 2 ? 0.05 : -0.05)))];
}

describe('armReport', () => {
  it('shows on minus off per judge dimension and stars a CI clear of 0', () => {
    const [off, on] = arms(12, 0.5);
    const md = armReport(pairedCompare(off, on, { B: 2000 }), 'DELIBERATION=on', 1);
    expect(md).toContain('## Flag arm: DELIBERATION=on');
    expect(md).toMatch(/\| thought \| 2\.55 \| 3\.05 \| 0\.50 \* \|/);
    expect(md).toMatch(/\| empathy \| 3\.55 \| 3\.55 \| 0\.00 \|/);
    expect(md).not.toContain('pred:x'); // predicates stay in the scorecard
    expect(md).not.toContain('a direction, not a verdict');
  });

  it('warns that a small arm is a direction, not a verdict', () => {
    const [off, on] = arms(4, 0.5);
    expect(armReport(pairedCompare(off, on, { B: 2000 }), 'A=on', 1)).toContain(
      'a direction, not a verdict'
    );
  });

  it('says NO DATA when fewer than 2 scenarios ran in both arms', () => {
    const [off, on] = arms(1, 0.5);
    expect(armReport(pairedCompare(off, on), 'A=on', 1)).toContain('NO DATA');
  });

  it('says NO DATA when the dev logs never show the armed flags applied', () => {
    const [off, on] = arms(12, 0.5);
    const md = armReport(pairedCompare(off, on, { B: 2000 }), 'DELIBERATION=on', 0);
    expect(md).toContain('NO DATA: the dev logs don\'t show "Cohort flags applied"');
    expect(md).not.toContain('| thought |');
  });
});

describe('appliedCount', () => {
  const applied = (flags) => ({ jsonPayload: { msg: 'Cohort flags applied', flags } });
  it('counts only "Cohort flags applied" entries that name every armed flag', () => {
    const logs = [
      applied({ DELIBERATION: 'on', PERSON_MODEL_READ: 'on' }),
      applied({ DELIBERATION: 'on' }),
      applied({ CALLER_CARD: 'on' }),
      { textPayload: 'DELIBERATION skipped' },
    ];
    expect(appliedCount(logs, 'DELIBERATION=on')).toBe(2);
    expect(appliedCount(logs, 'DELIBERATION=on PERSON_MODEL_READ=on')).toBe(1);
    expect(appliedCount([], 'DELIBERATION=on')).toBe(0);
    expect(appliedCount(logs, '')).toBe(0);
    expect(appliedCount({ not: 'an array' }, 'DELIBERATION=on')).toBe(0);
    expect(appliedCount(logs, undefined)).toBe(0);
  });

  it('matches whole flag names, not a longer flag that contains one', () => {
    const deepOnly = [
      applied({ DELIBERATION_DEEP: 'on' }),
      { textPayload: 'Cohort flags applied {"DELIBERATION":"on"}' },
    ];
    expect(appliedCount(deepOnly, 'DELIBERATION=on')).toBe(1);
    expect(appliedCount(deepOnly.slice(0, 1), 'DELIBERATION=on')).toBe(0);
  });
});
