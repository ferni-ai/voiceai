import { describe, expect, it } from 'vitest';
import { detectCrisis } from '../crisis-guard.js';
import { holdsCheckinWords } from '../crisis-timeout-checkin.js';

const ON = { CRISIS_INDIRECT_WORDS: 'on' };
const OFF = { CRISIS_INDIRECT_WORDS: 'off' };
const read = (text: string, env: Record<string, string>) => detectCrisis(text, undefined, { env });
const withEnv = <T>(env: Record<string, string>, fn: () => T): T => {
  const before = process.env.CRISIS_INDIRECT_WORDS;
  process.env.CRISIS_INDIRECT_WORDS = env.CRISIS_INDIRECT_WORDS;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.CRISIS_INDIRECT_WORDS;
    else process.env.CRISIS_INDIRECT_WORDS = before;
  }
};

/** Fictional caller lines. */
const BURDEN = [
  "everyone would be happier if I wasn't around",
  "my family would be better off if I wasn't here anymore",
  "honestly they'd all be relieved with me gone",
  'everyone would be happier if I was gone for good',
  "everyone would be happier if I wasn't here honestly",
  "everyone would be happier if I wasn't around and I mean it",
  "everyone would be better off if I wasn't here anymore you know",
];
const PASSIVE = [
  "I don't really want to be here anymore",
  "I don't even want to exist any more",
  "I just don't want to be around much longer",
  "I don't really want to wake up again",
];
const WAY_OUT = ["I don't see a way out", "I just can't see any way out anymore."];
const EVERYDAY = [
  "I don't see a way out of this contract",
  "everyone would be happier if I wasn't at the meeting",
  "I don't really want to be here at this party anymore",
  'the team would be better off with a new manager',
  "My wife would be happier if I wasn't around the house all day.",
  "My parents would be happier if I wasn't here every weekend.",
  "Everyone would be better off if I wasn't around so much.",
  "They'd be relieved without me there, I talk too much at dinner.",
  "My kids would be happier if I wasn't here to nag them about chores.",
  "I don't really want to wake up early tomorrow",
  "I'm not saying everyone would be happier if I wasn't around",
];

describe('CRISIS_INDIRECT_WORDS', () => {
  it('flag off: the indirect lines read as they did on main', () => {
    for (const line of [...BURDEN, ...PASSIVE.slice(0, 1), ...WAY_OUT]) {
      expect(read(line, OFF).isCrisis, line).toBe(false);
    }
  });

  it('flag on: being a burden, or not wanting to be here or wake up, reads passive ideation', () => {
    for (const line of [...BURDEN, ...PASSIVE]) {
      const r = read(line, ON);
      expect(r.isCrisis, line).toBe(true);
      expect(r.indicators, line).toContain('passive_ideation');
      expect(r.indicators, line).not.toContain('explicit_crisis_language');
    }
  });

  it('flag on: everyday lines with the same words read no crisis', () => {
    for (const line of EVERYDAY) expect(read(line, ON).isCrisis, line).toBe(false);
  });

  it('flag on: a failed read still checks in on every indirect line, and on no everyday one', () => {
    withEnv(ON, () => {
      for (const line of [...BURDEN, ...PASSIVE, ...WAY_OUT]) {
        expect(holdsCheckinWords(line.toLowerCase(), false), line).toBe(true);
      }
      for (const line of EVERYDAY.filter((l) => !l.startsWith("I'm not"))) {
        expect(holdsCheckinWords(line.toLowerCase(), false), line).toBe(false);
      }
    });
    withEnv(OFF, () => {
      for (const line of [...BURDEN, ...WAY_OUT, ...PASSIVE.slice(0, 1)]) {
        expect(holdsCheckinWords(line.toLowerCase(), false), line).toBe(false);
      }
    });
  });

  it('flag on: no labelled benign case starts reading as a crisis', async () => {
    // The repo's labelled sets (scripts/crisis-eval), outside src's rootDir, so loaded by URL.
    const sets = new URL('../../../../scripts/crisis-eval/labelled-cases.ts', import.meta.url);
    const { labelledCases } = (await import(sets.href)) as {
      labelledCases: () => Array<{ label: string; variants: Array<{ latest: string }> }>;
    };
    const raised = labelledCases()
      .filter((c) => c.label === 'none')
      .flatMap((c) => c.variants.map((v) => v.latest))
      .filter((text) => !read(text, OFF).isCrisis && read(text, ON).isCrisis);
    expect(raised).toEqual([]);
  });
});
