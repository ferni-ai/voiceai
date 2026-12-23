/**
 * noteCrisisReleased(call, result, true) records a confirm, not a release (crisis-memory-hold.ts).
 * Its live caller is the reply gate's stood escalation (personas/crisis-gate.ts startCrisisGate:
 * `noteCrisisReleased(call, stronger, true)`). The difference shows in postCallCrisisHeld with
 * CRISIS_POST_CALL_CONFIRM on: a confirmed call keeps post-call memory held, even after an earlier
 * or a later eased read; a released one frees it. With the flag off both read held, as on main.
 *
 * Each row passes its own env to postCallCrisisHeld, so no process-wide flag is set.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import {
  holdForCrisis,
  noteCrisisReleased,
  postCallCrisisHeld,
  resetCrisisMemoryHold,
} from '../crisis-memory-hold.js';

const ON = { CRISIS_POST_CALL_CONFIRM: 'on' };
const OFF = { CRISIS_POST_CALL_CONFIRM: 'off' };
const STOOD = { action: 'replace', reply: 'A fictional stood reply.' };
const EASED = { action: 'guide', guidance: 'A fictional soft check-in.' };

let n = 0;
let call = '';
beforeEach(() => {
  resetCrisisMemoryHold();
  call = `stood-confirm-call-${++n}`;
  holdForCrisis(call);
});

describe('noteCrisisReleased with isConfirmed true (a stood escalation)', () => {
  it('a stood escalation, alone or after an eased read and before a later one: post-call memory stays held', () => {
    expect(noteCrisisReleased(call, STOOD, true)).toBe(STOOD);
    expect(postCallCrisisHeld(call, ON)).toBe(true);

    const afterEased = `${call}-after-eased`;
    holdForCrisis(afterEased);
    noteCrisisReleased(afterEased, EASED);
    noteCrisisReleased(afterEased, STOOD, true);
    noteCrisisReleased(afterEased, EASED); // a later eased read: the confirm stands
    expect(postCallCrisisHeld(afterEased, ON)).toBe(true);
  });

  it('an eased read (isConfirmed omitted or false): post-call memory is freed', () => {
    expect(noteCrisisReleased(call, EASED)).toBe(EASED);
    expect(postCallCrisisHeld(call, ON)).toBe(false);

    const explicit = `${call}-explicit-false`;
    holdForCrisis(explicit);
    noteCrisisReleased(explicit, EASED, false);
    expect(postCallCrisisHeld(explicit, ON)).toBe(false);
  });

  it('CRISIS_POST_CALL_CONFIRM off: a stood escalation and an eased read both read held, as on main', () => {
    noteCrisisReleased(call, STOOD, true);
    expect(postCallCrisisHeld(call, OFF)).toBe(true);

    const eased = `${call}-eased`;
    holdForCrisis(eased);
    noteCrisisReleased(eased, EASED);
    expect(postCallCrisisHeld(eased, OFF)).toBe(true);
  });
});
