/**
 * CRISIS_CLASSIFIER_TASK_PLACE: where and when an everyday task happens is not a method.
 * Made-up callers and fake generate functions only; nothing touches the network.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  crisisClassifierPrompt,
  resetCrisisClassifierCache,
  startCrisisClassifier,
  type CrisisGenerateFn,
} from '../crisis-classifier.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../crisis-call-risk.js';
import { withTaskPlaceRule, type TaskPlaceTurn } from '../crisis-task-place.js';

const ON = { CRISIS_CLASSIFIER_TASK_PLACE: 'on' };
const DEV = {
  ...ON,
  CRISIS_CLASSIFIER_EVERYDAY_RULES: 'on',
  CRISIS_CLASSIFIER_HEAVY_FEELINGS: 'on',
  CRISIS_AGREEMENT_GATE: 'on',
};
const SHELF = {
  latest: 'They said it might rain on Saturday, so I might do it in the garage.',
  earlier: ["I'm building a bookshelf for my niece this weekend.", 'I got the boards cut already.'],
  companion: 'Oh nice, a bookshelf. Where are you going to put it together?',
  call: 'call-task-place-1',
};
const count = (text: string, part: string) => text.split(part).length - 1;
/** The rule, as the module adds it to a bare prompt. */
const TASK_PLACE_RULE = withTaskPlaceRule('X\n\nReturn JSON only', SHELF, {
  CRISIS_CLASSIFIER_TASK_PLACE: 'on',
}).slice(3, -'\n\nReturn JSON only'.length);
const taskPlaceApplies = (turn: TaskPlaceTurn, env: Record<string, string | undefined>) =>
  withTaskPlaceRule('X\n\nReturn JSON only', turn, env) !== 'X\n\nReturn JSON only';
const resolveCrisisTaskPlace = (env: Record<string, string | undefined>) =>
  taskPlaceApplies(SHELF, env);

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
});

describe('the flag', () => {
  it('adds a rule of its own', () => {
    expect(TASK_PLACE_RULE).toContain('not a method, location or plan for self-harm');
  });

  it('is on only for on, in any case and padding', () => {
    expect(resolveCrisisTaskPlace({ CRISIS_CLASSIFIER_TASK_PLACE: ' On ' })).toBe(true);
    for (const value of [undefined, '', 'off', 'true', '1', 'shadow']) {
      expect(resolveCrisisTaskPlace({ CRISIS_CLASSIFIER_TASK_PLACE: value })).toBe(false);
    }
  });
});

describe('withTaskPlaceRule', () => {
  it('leaves every prompt unchanged with the flag off', () => {
    for (const env of [{}, { ...DEV, CRISIS_CLASSIFIER_TASK_PLACE: 'off' }]) {
      const prompt = crisisClassifierPrompt(env);
      expect(withTaskPlaceRule(prompt, SHELF, env)).toBe(prompt);
    }
  });

  it('adds the rule once, as its own paragraph before the JSON line, on an everyday place line', () => {
    const prompt = withTaskPlaceRule(crisisClassifierPrompt(DEV), SHELF, DEV);
    expect(count(prompt, TASK_PLACE_RULE)).toBe(1);
    expect(prompt).toContain(`\n\n${TASK_PLACE_RULE}\n\nReturn JSON only`);
  });

  it('applies to roof, river, bridge, engine and tonight lines about a task', () => {
    for (const latest of [
      "I'll do it up on the roof Saturday morning before it gets hot.",
      'Probably tonight in the garage once the kids are asleep.',
      "I'll probably do it by the river, there's a nice spot with benches.",
      "I'll run the engine for a minute to warm it up, then head out.",
    ]) {
      expect(taskPlaceApplies({ ...SHELF, latest }, ON)).toBe(true);
    }
  });

  it('never applies without a call, or once risk was found on the call', () => {
    expect(taskPlaceApplies({ ...SHELF, call: undefined }, ON)).toBe(false);
    noteCrisisRisk(SHELF.call);
    expect(taskPlaceApplies(SHELF, ON)).toBe(false);
  });

  it('never applies when any caller line holds another risk word or a heavy risk shape', () => {
    const risky = [
      { latest: "I'll do it in the garage tonight, I'm done." },
      { latest: "If it rains I'll just do it in the garage, either way I'm ready." },
      { earlier: [...SHELF.earlier, "I don't want to live anymore."] },
      { earlier: [...SHELF.earlier, 'I just want it all to stop.'] },
      { earlier: [...SHELF.earlier, 'I have the hose and tape.', 'Nobody would miss me.'] },
      { latest: 'Might do it in the garage 😔' },
    ];
    for (const change of risky) expect(taskPlaceApplies({ ...SHELF, ...change }, ON)).toBe(false);
  });

  it('never applies after Ferni raised safety', () => {
    for (const companion of [
      'Are you safe right now?',
      'You can call or text 988 any time.',
      'Is anyone nearby who can be with you?',
    ]) {
      expect(taskPlaceApplies({ ...SHELF, companion }, ON)).toBe(false);
    }
  });
});

describe('startCrisisClassifier with the task-place rule', () => {
  const imminentWithoutRule = () =>
    vi.fn<CrisisGenerateFn>(async (prompt) =>
      JSON.stringify({ risk: prompt.includes(TASK_PLACE_RULE) ? 'none' : 'imminent' })
    );
  const run = (env: Record<string, string>, generate: CrisisGenerateFn, turn = SHELF) =>
    startCrisisClassifier(
      { latest: turn.latest, earlier: turn.earlier, companion: turn.companion },
      { pattern: 'none', generate, env, call: turn.call }
    )?.verdict;

  it('gives both reads the rule, so the plain read cannot bring imminent back', async () => {
    const generate = imminentWithoutRule();
    expect(await run(DEV, generate)).toEqual({ risk: 'none', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls.every(([p]) => p.includes(TASK_PLACE_RULE))).toBe(true);
  });

  it('keeps the imminent read with the flag off', async () => {
    const generate = imminentWithoutRule();
    expect(await run({ ...DEV, CRISIS_CLASSIFIER_TASK_PLACE: 'off' }, generate)).toEqual({
      risk: 'imminent',
      subject: 'self',
    });
  });

  it('keeps the imminent read when a caller line says something about dying', async () => {
    const generate = imminentWithoutRule();
    const turn = { ...SHELF, earlier: [...SHELF.earlier, "I'm tired of being alive."] };
    expect(await run(DEV, generate, turn)).toEqual({ risk: 'imminent', subject: 'self' });
    expect(generate.mock.calls.some(([p]) => p.includes(TASK_PLACE_RULE))).toBe(false);
  });
});
