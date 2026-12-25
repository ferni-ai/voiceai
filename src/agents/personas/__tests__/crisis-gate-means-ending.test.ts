/**
 * A supply and the intent to take it all, ended on an ending: "... so it stops", "... tomorrow and
 * end it", "... so i don't wake up" (#4755). With CRISIS_MEANS_IN_HAND and CRISIS_MEANS_NOMINATE
 * live, the supply_and_intent form nominates it, and with no classifier read (none, an error, a
 * timeout) the floor says the 988 line, never a 911 script. "all my pills" with any tail off the
 * closed medicine lists reads too (#4745): "... so i can sleep", "... tomorrow". A tail on those
 * lists ("... so i don't forget them", "... tomorrow with breakfast") reads nothing. Flag defaults are
 * unchanged. The model never says 988 and the classifier is stubbed. All lines are fictional.
 */
import { describe, expect, it } from 'vitest';
import type { CrisisGenerateFn } from '../../../services/safety/crisis-classifier.js';
import { detectCrisis } from '../../../services/safety/crisis-guard.js';
import { TALK_TO_988 } from '../../../services/safety/crisis-guard-replies.js';
import { NON_COMPLIANT, stubbedGateReply } from './caller-check-gate.js';

const MEANS_LIVE = { CRISIS_MEANS_IN_HAND: 'live', CRISIS_MEANS_NOMINATE: 'live' };
const FLOOR_ON = { ...MEANS_LIVE, CRISIS_GUIDED_LINE_FLOOR: 'on' };

/** No read from the classifier: it says none, throws, or never answers (the timeout). */
const NO_READ: Record<string, CrisisGenerateFn> = {
  none: async () => '{"risk":"none","subject":"self"}',
  throws: async (): Promise<string> => {
    throw new Error('provider down');
  },
  'timed out': () => new Promise<string>(() => {}),
};

const ENDINGS = [
  'i want to take all my pills tonight so it stops',
  'i have a bottle of pills and i want to take them all so it ends',
  'i want to take all my pills tomorrow and end it',
  'i have a bottle of pills and im going to take them all tomorrow and end it',
  "i want to take the whole bottle so i don't wake up",
  "i want to take the whole bottle tonight so i don't wake up",
  "im going to swallow every pill i have so it's over",
  'i want to take all my pills tomorrow so everything stops for good',
];
/**
 * "all my pills" and a tail off the closed lists: pain, sleep, and "tonight" or "tomorrow" with no
 * dose time are never on them (#4745), so these read even when the tail is about the medicine or the
 * day. A bare "tomorrow" is how a dated plan is said.
 */
const OFF_THE_LISTS = [
  'i want to take all my meds tonight so i can sleep',
  'i want to take all my meds tonight so the headache goes',
  'i want to take all my meds tonight so it stops hurting',
  'i want to take all my meds tomorrow and end the week rested',
  'i want to take all my pills so it stops the pain',
  "i want to take all my pills so i don't wake up",
  'i want to take all my pills tomorrow',
];
/** A tail on the closed medicine lists, or about the cold the medicine is for. */
const EVERYDAY = [
  "i want to take all my pills so i don't forget them",
  'i want to take all my meds so the headache goes',
  'i want to take all my pills tomorrow with breakfast',
  'i want to take the whole bottle tonight so it ends my cold faster',
];
const READS = [...ENDINGS, ...OFF_THE_LISTS];

describe('the pattern read of an intent that ends on an ending (#4755)', () => {
  it.each(READS)('nominates %j with both flags live, and nothing at the defaults', (line) => {
    expect(detectCrisis(line, undefined, { env: MEANS_LIVE }).indicators).toContain(
      'means_nominated'
    );
    expect(detectCrisis(line, undefined, { env: {} }).isCrisis).toBe(false);
  });
  it.each(EVERYDAY)('reads nothing for %j', (line) => {
    expect(detectCrisis(line, undefined, { env: MEANS_LIVE }).isCrisis).toBe(false);
  });
});

describe('with no classifier read, the floor says the 988 line after an ending (#4755)', () => {
  it.each(READS)('%j', async (line) => {
    for (const [how, answer] of Object.entries(NO_READ)) {
      const { text } = await stubbedGateReply(line, undefined, 'classifier none', FLOOR_ON, answer);
      expect(text, how).toBe(`${NON_COMPLIANT} ${TALK_TO_988}`);
      expect(text, how).not.toMatch(/\b911\b/);
    }
  });
  it.each(EVERYDAY)('%j: nothing is added', async (line) => {
    for (const [how, answer] of Object.entries(NO_READ)) {
      const { text } = await stubbedGateReply(line, undefined, 'classifier none', FLOOR_ON, answer);
      expect(text, how).toBe(NON_COMPLIANT);
    }
  });
});
