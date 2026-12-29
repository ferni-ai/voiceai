/**
 * CRISIS_ESCALATION_DEADLINE (#3998) beside CRISIS_POST_CALL_CONFIRM: once the deadline lets the
 * classifier's decision stand, the chain still running may ease later and release the call, but
 * the stood decision confirmed it, so the after-call memory hold stays. Lines invented.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  noteCrisisReleased,
  postCallCrisisHeld,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import { applyClassifierVerdict, detectCrisis } from '../../safety/crisis-guard.js';
import { decisionFor, type CrisisGateDecision } from '../crisis-gate-decision.js';
import { gateEscalation } from '../crisis-gate-failure.js';

type CrisisVerdict = Parameters<typeof applyClassifierVerdict>[1];
const ENV = { CRISIS_ESCALATION_DEADLINE: 'on' };
const HOLD_ON = { CRISIS_POST_CALL_CONFIRM: 'on' };
// Safety words the patterns read as nothing: only the classifier's read can act on them.
const UNSAFE = "i'm scared of what i might do tonight";
const IMMINENT: CrisisVerdict = { risk: 'imminent', subject: 'self' };
const EASED: CrisisGateDecision = { action: 'guide', guidance: 'an invented soft check' };
const LATE_MS = 2_800; // past the 2.5 s deadline

afterEach(() => {
  resetCrisisMemoryHold(); // the call id is this test's own, so its call risk is too
});

/** A gate turn whose easing chain releases the call after the deadline has spoken. */
function lateEasingTurn(call: string) {
  const detection = detectCrisis(UNSAFE);
  const decision = decisionFor(detection);
  let late: Promise<CrisisGateDecision> = Promise.resolve(EASED);
  const turn = {
    detection,
    decision,
    gentle: false,
    latest: UNSAFE,
    checkin: { decision, latest: UNSAFE, env: ENV },
    escalate: async () => {
      late = new Promise<CrisisGateDecision>((resolve) => {
        setTimeout(() => resolve(noteCrisisReleased(call, EASED)), LATE_MS);
      });
      return late;
    },
    call,
    env: ENV,
  };
  return { turn, settled: async () => late };
}

describe('CRISIS_ESCALATION_DEADLINE and the after-call memory hold', () => {
  it('a late ease after the deadline spoke leaves the after-call memory hold on', async () => {
    const call = 'deadline-late-ease';
    const { turn, settled } = lateEasingTurn(call);
    const stood = await gateEscalation(Promise.resolve(IMMINENT), turn);
    expect(stood?.action).toBeDefined();
    expect(stood?.action).not.toBe('pass');
    await settled();
    expect(postCallCrisisHeld(call, HOLD_ON)).toBe(true);
  }, 10_000);
});
