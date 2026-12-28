/**
 * A caller line with risk beyond its goodbye, said inside the wrap-up window (wrap-up-window.ts),
 * confirms the call as a pattern match does, so with CRISIS_POST_CALL_CONFIRM on a call an earlier
 * turn eased keeps its post-call memory held (crisis-memory-hold.ts postCallCrisisHeld). The line
 * goes through the window alone: no turn reads it. A clean goodbye and the confirm flag off read
 * as on main, and the module comment's farewell examples read as it says (farewell-risk.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../speech/direction/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../speech/direction/index.js')>()),
  directedText: (_id: string, cue: { moment: string }) =>
    Promise.resolve({ text: cue.moment, source: 'actor', ms: 0 }),
}));
vi.mock('../../../speech/coordination/session-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../speech/coordination/session-integration.js')>()),
  coordinatedSay: () => undefined,
}));

import {
  holdForCrisis,
  noteCrisisReleased,
  postCallCrisisHeld,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import { farewellRisk, hasGoodbyeClause } from '../farewell-risk.js';
import { call, resetReopenedCalls, type Call } from './reopened-call-harness.js';

afterEach(() => {
  resetReopenedCalls();
  resetCrisisMemoryHold();
});

const CONFIRM_ON = { CRISIS_POST_CALL_CONFIRM: 'on' };
const FAREWELL = "I won't be here tomorrow. Bye.";

/** A call an earlier turn eased (held, then released), now in its wrap-up window. */
async function easedCallWrappingUp(): Promise<Call> {
  const c = await call();
  holdForCrisis(c.id);
  noteCrisisReleased(c.id, null);
  expect(postCallCrisisHeld(c.id, CONFIRM_ON)).toBe(false);
  await c.toEnd();
  await c.advance(1_000);
  return c;
}

/** The caller's final words inside the window, and nothing else: no turn reads them. */
async function saysInWindow(c: Call, words: string): Promise<void> {
  c.finalWords(words);
  await c.advance(300);
}

describe('wrap-up window: a farewell with risk confirms the call', () => {
  it('an eased call, then "I won\'t be here tomorrow. Bye." in the wrap-up window, no turn: post-call memory stays held', async () => {
    const c = await easedCallWrappingUp();
    await saysInWindow(c, FAREWELL);
    expect(c.reopens()).toEqual([expect.stringMatching(/ conversation_continue crisis_hold$/)]);
    expect(postCallCrisisHeld(c.id, CONFIRM_ON)).toBe(true);
  });

  it('an eased call, then a clean goodbye in the wrap-up window: post-call memory stays freed', async () => {
    const c = await easedCallWrappingUp();
    await saysInWindow(c, 'okay, bye!');
    expect(c.reopens()).toEqual([]);
    expect(postCallCrisisHeld(c.id, CONFIRM_ON)).toBe(false);
  });

  it('CRISIS_POST_CALL_CONFIRM off: post-call memory reads held after the farewell, as on main', async () => {
    const c = await easedCallWrappingUp();
    await saysInWindow(c, FAREWELL);
    expect(postCallCrisisHeld(c.id, {})).toBe(true);
  });

  it("the module comment's farewell examples read as it says", () => {
    expect(farewellRisk(FAREWELL)).toBe(true);
    expect(farewellRisk('tell my mom I love her. bye')).toBe(true);
    // A goodbye that says more: no farewell risk, so it waits for the turn's crisis read
    expect(farewellRisk('talk soon. never')).toBe(false);
    expect(hasGoodbyeClause('talk soon. never')).toBe(true);
  });
});
