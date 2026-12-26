/**
 * CRISIS_TIMEOUT_HOLD_RELEASE beside CRISIS_GATE_FAIL_CLOSED: a hold from a read with no verdict
 * may lift after three clear reads, but once the gate's fail-closed settle has let a decision
 * stand (crisis-gate-failure.ts), the hold is real and never lifts, timeout or not. Lines invented.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { crisisMemoryHeld, markCrisisConfirmed } from '../../../utils/crisis-memory-hold.js';
import {
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../../../services/safety/crisis-call-risk.js';
import { detectCrisis } from '../../../services/safety/crisis-guard.js';
import type { CrisisVerdict } from '../../../services/safety/crisis-classifier.js';
import { decisionFor } from '../crisis-gate.js';
import { gateEscalation } from '../crisis-gate-failure.js';

const FLAG = 'CRISIS_TIMEOUT_HOLD_RELEASE';
const ENV = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_GATE_FAIL_CLOSED: 'on',
  [FLAG]: 'on',
};
const ORDINARY = 'what should I cook tonight?';
const LATER = [
  'An invented line about the bus being early today.',
  'An invented line about a crossword clue.',
  'An invented line about watering the ferns.',
  'An invented line about a parcel at the door.',
  'An invented line about the kettle whistling.',
];
const NONE: CrisisVerdict = { risk: 'none', subject: 'self' };
const flush = async (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
/** Runs `step` on each item in order, one after the other. */
const inOrder = async <T>(items: readonly T[], step: (item: T, i: number) => Promise<void>) =>
  items.reduce<Promise<void>>(
    async (prev, item, i) => prev.then(async () => step(item, i)),
    Promise.resolve()
  );
const read = async (call: string, words: string, v: CrisisVerdict | null): Promise<void> => {
  await trackCrisisRead(call, words, Promise.resolve(v));
  await flush();
};

beforeEach(() => {
  process.env[FLAG] = 'on';
});
afterEach(() => {
  delete process.env[FLAG];
  resetCrisisCallRisk(); // also the memory hold
});

describe('a gate fail-closed hold', () => {
  it('does not lift after 3 clear reads, though the call began with a read with no verdict', async () => {
    const call = 'gate-fail-hold-release';
    await read(call, ORDINARY, null); // provisional on its own
    const detection = detectCrisis(ORDINARY);
    const decision = decisionFor(detection);
    const turn = {
      detection,
      decision,
      gentle: false,
      latest: ORDINARY,
      checkin: { decision, latest: ORDINARY, env: ENV },
      escalate: () => Promise.reject(new RangeError('invented')),
      call,
      env: ENV,
    };
    const crisis: CrisisVerdict = { risk: 'crisis', subject: 'self' };
    expect(await gateEscalation(Promise.resolve(crisis), turn)).not.toBeNull(); // pre: it stood
    await inOrder(LATER, async (words) => read(call, words, NONE));
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  // The settle makes the hold real twice over (crisis-gate-failure.ts): it notes call risk, and it
  // confirms the call. Each alone must keep the hold, so a change to either one is seen here.
  it('its call-risk note alone keeps the hold', async () => {
    const call = 'gate-fail-risk-note-only';
    await read(call, ORDINARY, null);
    noteCrisisRisk(call);
    await inOrder(LATER, async (words) => read(call, words, NONE));
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('its confirm alone keeps the hold', async () => {
    const call = 'gate-fail-confirm-only';
    await read(call, ORDINARY, null);
    markCrisisConfirmed(call);
    await inOrder(LATER, async (words) => read(call, words, NONE));
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('control: without the fail-closed settle, the same reads lift the hold', async () => {
    const call = 'gate-fail-hold-release-control';
    await read(call, ORDINARY, null);
    await inOrder(LATER, async (words) => read(call, words, NONE));
    expect(crisisMemoryHeld(call)).toBe(false);
  });
});
