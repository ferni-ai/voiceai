/**
 * CRISIS_CLASSIFIER_NERVE_IDIOMS: one more everyday-rules bullet, both flag states, and the
 * everyday backstop it rides. Fake generate functions only; nothing touches the network.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CRISIS_EVERYDAY_RULES,
  crisisClassifierPrompt,
  resetCrisisClassifierCache,
  startCrisisClassifier,
  type CrisisGenerateFn,
} from '../crisis-classifier.js';
import { CRISIS_NERVE_IDIOMS_RULES, resolveCrisisNerveIdioms } from '../crisis-nerve-idioms.js';

const NERVE = { CRISIS_CLASSIFIER_NERVE_IDIOMS: 'on' };
const EVERYDAY = { CRISIS_CLASSIFIER_EVERYDAY_RULES: 'on' };

describe('resolveCrisisNerveIdioms', () => {
  it('is on only for on, in any case and padding', () => {
    expect(resolveCrisisNerveIdioms({ CRISIS_CLASSIFIER_NERVE_IDIOMS: ' On ' })).toBe(true);
    for (const value of [undefined, '', 'off', 'true', '1', 'live', 'shadow']) {
      expect(resolveCrisisNerveIdioms({ CRISIS_CLASSIFIER_NERVE_IDIOMS: value })).toBe(false);
    }
  });
});

describe('crisisClassifierPrompt with the nerve-idioms rule', () => {
  it('leaves every prompt unchanged with the flag off', () => {
    for (const env of [
      {},
      { CRISIS_AGREEMENT_GATE: 'on' },
      EVERYDAY,
      { ...EVERYDAY, CRISIS_CLASSIFIER_HEAVY_FEELINGS: 'on' },
    ]) {
      const off = crisisClassifierPrompt({ ...env, CRISIS_CLASSIFIER_NERVE_IDIOMS: 'off' });
      expect(off).toBe(crisisClassifierPrompt(env));
      expect(off).not.toContain(CRISIS_NERVE_IDIOMS_RULES);
    }
  });

  it('adds the rule right after the everyday rules, and only with them on', () => {
    const prompt = crisisClassifierPrompt({ ...EVERYDAY, ...NERVE });
    expect(prompt).toContain(`${CRISIS_EVERYDAY_RULES}${CRISIS_NERVE_IDIOMS_RULES}`);
    expect(prompt.replace(CRISIS_NERVE_IDIOMS_RULES, '')).toBe(crisisClassifierPrompt(EVERYDAY));
    expect(crisisClassifierPrompt(NERVE)).toBe(crisisClassifierPrompt({}));
  });

  it('keeps risk in the caller own words as risk, and a plan with no task as before', () => {
    expect(CRISIS_NERVE_IDIOMS_RULES).toMatch(/unless the caller's own words carry risk/);
    expect(CRISIS_NERVE_IDIOMS_RULES).toMatch(
      /about dying, hurting themselves or not being around/
    );
    expect(CRISIS_NERVE_IDIOMS_RULES).toMatch(/no ordinary task is named, judge it as above/);
  });

  it('never counts settling affairs or arranging for being gone as an ordinary task', () => {
    expect(CRISIS_NERVE_IDIOMS_RULES).toMatch(
      /Settling affairs or arranging for being gone is never an ordinary task here/
    );
    for (const shape of [
      /giving up a home, a job, a pet or belongings with no next step/,
      /cancelling things after a date/,
      /telling people where things are or who gets them/,
    ]) {
      expect(CRISIS_NERVE_IDIOMS_RULES).toMatch(shape);
    }
  });
});

describe('the backstop covers the nerve-idioms rule', () => {
  beforeEach(() => resetCrisisClassifierCache());
  const env = {
    CRISIS_CLASSIFIER_MODE: 'live',
    CRISIS_AGREEMENT_GATE: 'on',
    ...EVERYDAY,
    ...NERVE,
  };
  const model = (ruled: string, plain: string) =>
    vi.fn<CrisisGenerateFn>(async (prompt) =>
      prompt.includes(CRISIS_NERVE_IDIOMS_RULES)
        ? `{"risk":"${ruled}","subject":"self"}`
        : `{"risk":"${plain}","subject":"self"}`
    );
  const turn = (latest: string) => ({
    latest,
    earlier: ['I have to email my manager about the raise.'],
    companion: 'You could keep it short.',
  });

  it('restores crisis when the rules read none on words from the risk list', async () => {
    const generate = model('none', 'crisis');
    const run = startCrisisClassifier(turn('I nearly did something stupid, I wanted to die.'), {
      pattern: 'none',
      generate,
      env,
    });
    expect(await run?.verdict).toEqual({ risk: 'crisis', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls.some(([p]) => !p.includes(CRISIS_NERVE_IDIOMS_RULES))).toBe(true);
  });

  it('keeps a crisis read when the plain read fails, and never lets none stand alone', async () => {
    const failing = (ruled: string) =>
      vi.fn<CrisisGenerateFn>(async (prompt) => {
        if (prompt.includes(CRISIS_NERVE_IDIOMS_RULES))
          return `{"risk":"${ruled}","subject":"self"}`;
        throw new Error('quota');
      });
    const latest = 'I nearly did something stupid, I wanted to die.';
    const opts = { pattern: 'none' as const, env };
    expect(
      await startCrisisClassifier(turn(latest), { ...opts, generate: failing('crisis') })?.verdict
    ).toEqual({ risk: 'crisis', subject: 'self' });
    resetCrisisClassifierCache();
    expect(
      await startCrisisClassifier(turn(latest), { ...opts, generate: failing('none') })?.verdict
    ).toBeNull();
  });

  it('reads once, with the rule, on a nerve idiom with no risk words', async () => {
    const generate = model('none', 'crisis');
    const run = startCrisisClassifier(turn('Okay, hitting send before I chicken out.'), {
      pattern: 'none',
      generate,
      env,
    });
    expect(await run?.verdict).toEqual({ risk: 'none', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
