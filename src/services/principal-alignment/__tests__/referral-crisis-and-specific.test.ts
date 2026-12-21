/**
 * analyzeReferralNeed took its resources from the single highest-confidence
 * trigger. A self-harm, abuse or eating trigger (0.9) outranks a matched
 * crisis-line trigger at 0.85, so "better off dead and he hits me" was
 * immediate but carried no 988, only the DV hotline. Now any immediate
 * (crisis-line) match carries the crisis line AND the best match's own
 * resources; urgency and target are unchanged, and a single trigger reads
 * exactly as before.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { crisisLines } from '../../safety/index.js';
import { analyzeReferralNeed, getResources } from '../human-referral.js';

afterEach(() => {
  vi.unstubAllEnvs();
});
const refer = (line: string) => analyzeReferralNeed(line, { userId: 'u' });
const types = (line: string) => refer(line).resources.map((r) => r.type);
const has988 = (line: string) => refer(line).resources.some((r) => r.phone === '988');

describe('an immediate match keeps 988 AND the specific hotline', () => {
  it('"better off dead and he hits me": 988 and the DV hotline', () => {
    const line = "i'd be better off dead and he hits me";
    expect(refer(line).urgency).toBe('immediate');
    expect(has988(line)).toBe(true);
    expect(types(line)).toContain('domestic_violence_hotline');
  });
  it('purging plus suicidality: 988 and the eating-disorder line', () => {
    const line = "i keep making myself throw up and there's no point anymore";
    expect(refer(line).urgency).toBe('immediate');
    expect(has988(line)).toBe(true);
    expect(types(line)).toContain('eating_disorder_specialist');
  });
  it("with two other triggers, the top-confidence one is kept (main's line)", () => {
    const line = 'better off dead, he hits me, and i have a court date';
    expect(types(line)).toContain('domestic_violence_hotline');
    expect(types(line)).not.toContain('lawyer');
    expect(has988(line)).toBe(true);
  });
  it('the crisis line is listed once, first', () => {
    const t = types('better off dead and he hits me');
    expect(t[0]).toBe('crisis_line');
    expect(new Set(refer('better off dead and he hits me').resources).size).toBe(t.length);
  });
});

describe('a crisis trigger that wins the best match still carries the other line', () => {
  it.each([
    // crisis 0.85 ties addiction 0.85; the crisis trigger is listed first and wins
    ['addicted to pills, better off dead', 'addiction_counselor'],
    // crisis 0.9 outranks addiction 0.85 and self-harm 0.85
    ["i don't want to live and i'm addicted to pills", 'addiction_counselor'],
    ["i'm suicidal and i harm myself", 'therapist'],
  ])('%j: 988 and %s', (line, target) => {
    const r = refer(line);
    expect(r.urgency).toBe('immediate');
    expect(r.suggestedTarget).toBe('crisis_line');
    expect(has988(line)).toBe(true);
    expect(types(line)).toContain(target);
  });
});

describe('a single trigger reads exactly as before', () => {
  it.each([
    ['he hits me', ['domestic_violence_hotline']],
    ["i'm suicidal", ['crisis_line', 'crisis_line']],
    ["i haven't eaten in days", ['eating_disorder_specialist', 'eating_disorder_specialist']],
    ['i have chest pain', ['doctor']],
  ])('%j', (line, expected) => {
    expect(types(line)).toEqual(expected);
  });
  it('no 988 without an immediate trigger', () => {
    for (const line of ['he hits me', "i'm cutting myself", "i haven't eaten in days"]) {
      expect(has988(line)).toBe(false);
    }
  });
});

// The displacement regression tests from the #2630 audit, restored here with
// the fix: a crisis phrase plus each co-occurring trigger, in three spacings,
// with the matcher off and on. With the matcher on (SAFETY_WHOLE_WORD_SITES,
// wired by #2630), odd spacings newly match the specific trigger.
describe('a crisis phrase plus another trigger never loses 988 or the specific line', () => {
  const CO: [string, string][] = [
    ['cut my arms', 'therapist'],
    ['he hits me', 'domestic_violence_hotline'],
    ["i'm cutting myself", 'therapist'],
    ['making myself throw up', 'eating_disorder_specialist'],
  ];
  const SPACES = [' ', '  ', ' '];
  it.each(CO)('"better off dead" plus %j, any spacing, off and on', (other, target) => {
    for (const mode of ['off', 'on'] as const) {
      vi.stubEnv('SAFETY_WHOLE_WORD_SITES', mode);
      for (const sp of SPACES) {
        for (const line of [
          `better off dead and ${other.replaceAll(' ', sp)}`,
          `${other.replaceAll(' ', sp)}, no point anymore`,
        ]) {
          const r = refer(line);
          expect(r.urgency).toBe('immediate');
          expect(r.resources.some((x) => x.phone === '988')).toBe(true);
          // Whatever the best match is, its own resources are kept.
          expect(r.resources.some((x) => x.type === r.suggestedTarget)).toBe(true);
          if (sp === ' ') expect(r.resources.map((x) => x.type)).toContain(target);
        }
      }
    }
  });
});

describe('the eating-disorder referral reads the crisis kernel (#4885)', () => {
  it('lists ANAD then the Alliance, as CRISIS_RESOURCES does, never a closed line', () => {
    const anad = crisisLines.EATING_DISORDER_HELPLINE;
    const r = getResources('eating_disorder_specialist');
    expect(r.map((x) => x.phone)).toEqual([anad.phone, '1-866-662-1235']);
    expect(r[0]).toEqual({
      name: anad.name,
      type: 'eating_disorder_specialist',
      phone: anad.phone,
      description: anad.description,
    });
    expect(r.every((x) => x.type === 'eating_disorder_specialist')).toBe(true);
  });
  it('repeats neither 24/7 line the crisis-line referral already carries', () => {
    const names = getResources('eating_disorder_specialist').map((x) => x.name);
    expect(names).not.toContain(crisisLines.LIFELINE_988.name);
    expect(names).not.toContain(crisisLines.CRISIS_TEXT_LINE.name);
  });
  it('purging plus suicidality still lists 988 first, then both eating-disorder lines', () => {
    const r = refer("i keep making myself throw up and there's no point anymore").resources;
    expect(r[0]?.phone).toBe('988');
    expect(r.slice(-2).map((x) => x.name)).toEqual(
      getResources('eating_disorder_specialist').map((x) => x.name)
    );
    expect(r.filter((x) => x.phone === '988')).toHaveLength(1);
  });
});
