/**
 * The placedCall mark has two ends: voice-agent-entry writes callerVerification(...) onto the
 * call's userData (verified-caller.ts), and not-owner-reason.ts reads `placedCall` from it by
 * shape (it takes no services import). This joins the two through the live call's confirm gate
 * (installLiveCallBehaviors), so a rename on either side fails here: a call Ferni placed is
 * never asked "am I talking to <owner>?", any other signed-in app call with a guest is.
 * Names are fictional: the account is Sam's, the guest is Raj.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installLiveCallBehaviors } from '../../../agents/multi-agent/live-call-behaviors.js';
import { roomGuestsNote } from '../../../agents/personas/room-guests.js';
import { rememberDispatchIdentity } from '../../../agents/voice-agent-entry/caller-recognition.js';
import { withOutreachConfirmation } from '../../../tools/domains/communication/outreach/outreach-confirm.js';
import { callerVerification } from '../verified-caller.js';

const sent = vi.fn(async () => 'sent');
const GATED = withOutreachConfirmation(
  {
    id: 'placedMarkTestSend',
    name: 'Placed Mark Test Send',
    description: '',
    domain: 'communication',
    create: () => ({ description: '', execute: sent }),
  },
  { prepare: async (args) => ({ args, readBack: 'Text Mia: running late' }) }
);

/**
 * A signed-in app call on Sam's account whose userData carries callerVerification's record.
 * The dispatch names no job type, so the userData mark is the only placed-call signal.
 */
function liveCall(sessionId: string, mark: ReturnType<typeof callerVerification>) {
  const session = {
    on: () => undefined,
    interrupt: vi.fn(),
    clearUserTurn: vi.fn(),
    generateReply: vi.fn(),
    currentAgent: {},
    agentState: 'listening',
    userData: {
      userId: 'user-1',
      userName: 'Sam',
      services: { sessionId, userProfile: { name: 'Sam Rivera', preferredName: 'Sam' } },
      ...mark,
    },
  };
  rememberDispatchIdentity(sessionId, 'web_auth', undefined);
  installLiveCallBehaviors({
    session: session as never,
    sessionWithEvents: session,
    sessionEventHandlers: [],
    cleanupFunctions: [],
    sessionId,
    userId: 'user-1',
  });
  roomGuestsNote(session, 'Hi Ferni.');
  return session;
}

/** Raj speaks up, then a send is tried: was Sam asked for? (The send is refused either way.) */
async function asksForOwner(sessionId: string, mark: ReturnType<typeof callerVerification>) {
  const session = liveCall(sessionId, mark);
  roomGuestsNote(session, 'Hey Ferni, this is Raj, a friend of Sam.');
  const tool = GATED.create({ userId: 'user-1', agentId: 'ferni' } as never) as {
    execute: (a: unknown, o: unknown) => Promise<unknown>;
  };
  const out = String(
    await tool.execute({ contact: 'Mia' }, { ctx: { session }, toolCallId: `${sessionId}-1` })
  );
  return { refused: /^Nothing was sent/.test(out), asks: out.includes('am I talking to Sam?') };
}

beforeEach(() => {
  vi.stubEnv('INTERRUPT_TRACE', 'off');
  vi.stubEnv('NAME_GUEST_NAMES_OWNER', 'on');
  vi.stubEnv('NAME_CAPTURE_STRICT', 'on');
  vi.stubEnv('ROOM_GUESTS', 'off');
  vi.stubEnv('OUTREACH_SERVER_CONFIRM', 'off');
  vi.stubEnv('CALL_CONSENT_CLASSIFIER', 'off');
  vi.stubEnv('PLACED_CALL_NOT_OWNER_PROOF', 'off');
});
afterEach(() => vi.unstubAllEnvs());

describe('the placedCall mark verified-caller writes is the one the reclaim reads', () => {
  it('callerVerification marks a proactive_outreach call as placed, an inbound one not', () => {
    expect(callerVerification(true, 'proactive_outreach').placedCall).toBe(true);
    expect(callerVerification(false, 'inbound').placedCall).toBe(false);
  });

  it('a call Ferni placed is never asked for the owner; an inbound-typed app call is', async () => {
    const placed = await asksForOwner(
      'mark-placed',
      callerVerification(true, 'proactive_outreach')
    );
    const other = await asksForOwner('mark-other', callerVerification(false, 'inbound'));
    expect({ placed, other }).toEqual({
      placed: { refused: true, asks: false },
      other: { refused: true, asks: true },
    });
    expect(sent).not.toHaveBeenCalled();
  });
});
