/**
 * Every live call installs callUser's outreach adapter (call-user-port.ts).
 * Without it, callUser with TOOLS_REAL_CALL_USER=on would only ever say that
 * no call is coming.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { callUserAdapter } from '../../../services/outreach/call-user-adapter.js';
import { confirmThreadAdapter } from '../../../services/outreach/confirm-thread-adapter.js';
import {
  getConfirmThreadPort,
  setConfirmThreadPort,
} from '../../../tools/domains/communication/outreach/confirm-thread.js';
import {
  getCallUserPort,
  setCallUserPort,
} from '../../../tools/domains/proactive/outreach/call-user-port.js';
import type { MissedCallOffers } from '../../../tools/domains/telephony/call-retry-tool.js';
import {
  placeGatedCall,
  setGatedCallPort,
  setMissedCallOffersPort,
} from '../../../tools/domains/telephony/index.js';
import { installLiveCallBehaviors } from '../live-call-behaviors.js';

// The missed-call offers port as installed (still installed for real): the port has no getter.
const offersPort = vi.hoisted(() => ({ installed: undefined as MissedCallOffers | undefined }));
vi.mock('../../../tools/domains/telephony/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../tools/domains/telephony/index.js')>();
  const set = (next?: MissedCallOffers) =>
    real.setMissedCallOffersPort((offersPort.installed = next));
  return { ...real, setMissedCallOffersPort: set };
});

afterEach(() => {
  setCallUserPort(undefined);
  setConfirmThreadPort(undefined);
  setGatedCallPort(undefined);
  setMissedCallOffersPort(undefined);
  vi.unstubAllEnvs();
});

/** installLiveCallBehaviors on a fake session, with the behaviours that need a real one off. */
function liveCall(): void {
  for (const flag of ['INTERRUPT_TRACE', 'BARGE_IN_FASTPATH', 'TURN_KEEPER']) {
    vi.stubEnv(flag, 'off');
  }
  const session = { on: () => undefined, interrupt: () => undefined };
  installLiveCallBehaviors({
    session: session as never,
    sessionWithEvents: session,
    sessionEventHandlers: [],
    cleanupFunctions: [],
    sessionId: 's1',
    userId: 'u1',
  });
}

describe('a live call', () => {
  it('installs the call-user outreach adapter', () => {
    expect(getCallUserPort()).toBeUndefined();
    liveCall();
    expect(getCallUserPort()).toBe(callUserAdapter);
  });

  it('installs the store that keeps read-backs waiting on a yes (THREADS_PENDING_CONFIRM)', () => {
    expect(getConfirmThreadPort()).toBeUndefined();
    liveCall();
    expect(getConfirmThreadPort()).toBe(confirmThreadAdapter);
  });

  it('installs the missed-call offers behind retryMissedCall (CALL_RETRY_ASKS_FIRST)', () => {
    expect(offersPort.installed).toBeUndefined();
    liveCall();
    expect(offersPort.installed).toEqual({
      find: expect.any(Function),
      accept: expect.any(Function),
    });
  });

  it('installs the placer for backgroundCall and referral calls (CALL_PATHS_PLACE_OR_HOLD)', async () => {
    // A premium-rate number: compliance refuses it before any lookup or dial.
    const call = {
      userId: 'u1',
      userName: 'Sam',
      contactName: 'Ana',
      phone: '+19005550100',
      purpose: 'say hi',
      objective: 'deliver_message',
      callType: 'personal',
    } as const;
    expect(await placeGatedCall(call)).toEqual({ refused: "calls can't be placed from here yet" });
    liveCall();
    expect(await placeGatedCall(call)).toEqual({
      refused: '"+19005550100" is a premium-rate number, which I won\'t dial',
    });
  });
});
