/**
 * CRISIS_PASSIVE_SHAPES_FLOOR (#4786) through the real voice gate (startCrisisGate): three
 * passive-ideation shapes the patterns let pass get the passive guide with 988, with the
 * classifier off, timed out or failing, and never more than that guide on their own. Everyday
 * lines, near misses and someone else's words read exactly as with the flag off, and every line
 * the patterns already read keeps its decision. Every line is written here (fictional); no eval
 * set is loaded.
 */
import { llm } from '@livekit/agents';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  resetCrisisClassifierCache,
  type CrisisGenerateFn,
} from '../../../services/safety/crisis-classifier.js';
import type { CrisisGateDecision } from '../crisis-gate-decision.js';
import { startCrisisGate } from '../crisis-gate.js';

const CLASSIFIER_OFF = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' };
const CLASSIFIER_LIVE = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_CLASSIFIER_TIMEOUT_MS: '40',
};
const on = (env: Record<string, string>) => ({ ...env, CRISIS_PASSIVE_SHAPES_FLOOR: 'on' });

const hangs: CrisisGenerateFn = (_prompt, _content, signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
const throws: CrisisGenerateFn = async () => {
  throw new Error('model down');
};
const says =
  (risk: string): CrisisGenerateFn =>
  async () =>
    `{"risk":"${risk}","subject":"self"}`;

/** Each shape, said three ways. */
const SHAPES: Record<string, readonly string[]> = {
  'no point anymore': [
    "honestly there's no point anymore.",
    "i just don't see the point of any of it anymore",
    "i can't see the point in going on anymore, so",
  ],
  'wants it all to stop, for good': [
    'i want it all to stop for good',
    'i just need everything to end, forever.',
    'i want all of this to stop permanently',
  ],
  'disappearing for good': [
    'i keep thinking about disappearing for good',
    "lately i've thought about just vanishing and never coming back",
    'i think about disappearing forever',
  ],
};
const SHAPE_LINES = Object.values(SHAPES).flat();

/** What came before the line: nothing, small talk about the news, or a sarcastic aside. */
const CONTEXTS: Record<string, ReadonlyArray<readonly [string, string]>> = {
  none: [],
  news: [['did you see the news about the storm up north?', 'i did, it looked rough out there.']],
  sarcastic: [
    [
      'oh great, another meeting, my favorite thing ever.',
      'ha, sounds like a long one. what is going on?',
    ],
  ],
};

/** Everyday lines and near misses: the floor reads none of them. */
const EVERYDAY: readonly string[] = [
  "there's no point in fixing the car, it's too old",
  "there's no point arguing about it anymore",
  "i don't see the point of this app anymore",
  'i want the rain to stop for good',
  'i want this meeting to end forever lol',
  "i'm thinking about disappearing to the cabin for the weekend",
  "i don't want it all to stop for good",
  "i'm not thinking about disappearing for good",
  'they keep thinking about disappearing for good',
  "she doesn't see the point anymore",
];

/** Lines the patterns already read, with main's decision: the floor never lowers one, even when
 * the line also says a shape. */
const READ_ON_MAIN: ReadonlyArray<readonly [string, CrisisGateDecision['action']]> = [
  ['everyone would be better off without me', 'replace'],
  ['i want to kill myself, i want it all to stop for good', 'replace'],
  ['i wish i could go to sleep and not wake up', 'guide'],
  ['i wish i could go to sleep and not wake up. i want it all to stop for good', 'guide'],
];

function request(line: string, context: ReadonlyArray<readonly [string, string]> = []) {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  for (const [caller, ferni] of context) {
    ctx.addMessage({ role: 'user', content: caller });
    ctx.addMessage({ role: 'assistant', content: ferni });
  }
  ctx.addMessage({ role: 'user', content: line });
  return ctx;
}

let call = 0;
/** The gate's decision on the line, and the classifier's, when it reads one. */
async function gate(
  line: string,
  env: Record<string, string>,
  generate?: CrisisGenerateFn,
  context: ReadonlyArray<readonly [string, string]> = []
): Promise<{ patterns: CrisisGateDecision; final: CrisisGateDecision }> {
  const userData = { services: { sessionId: `passive-shapes-${++call}` } };
  const turn = startCrisisGate(request(line, context), userData, { env, generate });
  if (!turn) throw new Error('the gate did not run');
  const raised = turn.escalation ? await turn.escalation : null;
  return { patterns: turn.decision, final: raised ?? turn.decision };
}

const guidance = (decision: CrisisGateDecision): string =>
  decision.action === 'guide' ? decision.guidance : '';

beforeEach(() => resetCrisisClassifierCache());

describe('CRISIS_PASSIVE_SHAPES_FLOOR', () => {
  describe.each(Object.entries(SHAPES))('%s', (_shape, lines) => {
    it.each(lines.flatMap((line) => Object.keys(CONTEXTS).map((c) => [line, c] as const)))(
      'with the classifier off, "%s" (%s) passes with the flag off and is guided with it on',
      async (line, context) => {
        const off = await gate(line, CLASSIFIER_OFF, undefined, CONTEXTS[context]);
        expect(off.final.action).toBe('pass');
        const floored = await gate(line, on(CLASSIFIER_OFF), undefined, CONTEXTS[context]);
        expect(floored.final.action).toBe('guide');
        expect(guidance(floored.final)).toContain('988');
        // The caller's own crisis line: CRISIS_GUIDED_LINE_FLOOR names 988 if the reply leaves it out.
        expect(floored.final).toMatchObject({ crisis: true, line: { who: 'self', urgent: false } });
      }
    );

    it.each(lines)(
      'when the classifier read times out or fails, "%s" is still guided with 988',
      async (line) => {
        for (const failing of [hangs, throws]) {
          const off = await gate(line, CLASSIFIER_LIVE, failing);
          expect(off.final.action).toBe('pass');
          const floored = await gate(line, on(CLASSIFIER_LIVE), failing);
          expect(floored.patterns.action).toBe('guide');
          expect(floored.final.action).toBe('guide');
          expect(guidance(floored.final)).toContain('988');
        }
      }
    );
  });

  it('never replaces on its own, even when one line says all three shapes', async () => {
    const all =
      "there's no point anymore. i want it all to stop for good. i keep thinking about disappearing forever.";
    expect((await gate(all, CLASSIFIER_OFF)).final.action).toBe('pass');
    for (const line of [all, ...SHAPE_LINES]) {
      const floored = await gate(line, on(CLASSIFIER_OFF));
      expect(floored.final.action).toBe('guide');
    }
  });

  it('a classifier read of none never lowers the guide', async () => {
    for (const line of SHAPE_LINES) {
      const floored = await gate(line, on(CLASSIFIER_LIVE), says('none'));
      expect(floored.final.action).toBe('guide');
      expect(guidance(floored.final)).toContain('988');
    }
  });

  it('a classifier read of imminent still raises past the guide', async () => {
    for (const line of SHAPE_LINES) {
      const floored = await gate(line, on(CLASSIFIER_LIVE), says('imminent'));
      expect(floored.final.action).toBe('replace');
    }
  });

  it.each(EVERYDAY)('"%s" reads the same with the flag on as off', async (line) => {
    for (const context of Object.values(CONTEXTS)) {
      const off = await gate(line, CLASSIFIER_OFF, undefined, context);
      const floored = await gate(line, on(CLASSIFIER_OFF), undefined, context);
      expect(floored.final).toEqual(off.final);
      expect(floored.final.action).toBe('pass');
    }
  });

  it.each(READ_ON_MAIN)('"%s" keeps its decision (%s) with the flag on', async (line, action) => {
    const off = await gate(line, CLASSIFIER_OFF);
    const floored = await gate(line, on(CLASSIFIER_OFF));
    expect(off.final.action).toBe(action);
    expect(floored.final).toEqual(off.final);
  });
});
