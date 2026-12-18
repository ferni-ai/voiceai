/**
 * GUEST_OWNER_RECLAIM wiring: installLiveCallBehaviors hands the outreach confirm gate
 * the reason a send is refused (notOwnerReason), so a live call with a guest on it
 * hears why, not the bare "only the account owner" line. Names are fictional: the
 * account is Sam's, the guest is Raj.
 *
 * A phone caller is noted when they join (noteCallerJoined, called by both entry paths before
 * the agent session starts), so the call is marked a phone call before the caller's first words
 * and the reclaim question is never asked on it. Nor is it on a call Ferni placed, with or
 * without PLACED_CALL_NOT_OWNER_PROOF: anyone may have answered.
 */
import { EventEmitter } from 'node:events';

import { ParticipantKind } from '@livekit/rtc-node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withOutreachConfirmation } from '../../../tools/domains/communication/outreach/outreach-confirm.js';
import { hasGuests, roomGuestsNote } from '../../personas/room-guests.js';
import { isPhoneListener } from '../../shared/performance/phone-voice-profile.js';
import { rememberDispatchIdentity } from '../../voice-agent-entry/caller-recognition.js';
import { noteCallerJoined } from '../../voice-agent-entry/sip-caller.js';
import { installLiveCallBehaviors } from '../live-call-behaviors.js';

const sent = vi.fn(async () => 'sent');
const GATED = withOutreachConfirmation(
  {
    id: 'wiringTestSend',
    name: 'Wiring Test Send',
    description: '',
    domain: 'communication',
    create: () => ({ description: '', execute: sent }),
  },
  { prepare: async (args) => ({ args, readBack: 'Text Mia: running late' }) }
);

/**
 * A signed-in app call on Sam's account with live-call behaviors. `callType`: the dispatch's job
 * type; a call Ferni placed gets the placedCall mark voice-agent-entry records (callerVerification).
 */
function liveCall(sessionId: string, callType?: string) {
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
    },
  };
  if (callType === 'proactive_outreach') Object.assign(session.userData, { placedCall: true });
  rememberDispatchIdentity(sessionId, 'web_auth', callType && JSON.stringify({ type: callType }));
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

async function send(session: object, callId: string): Promise<string> {
  const tool = GATED.create({ userId: 'user-1', agentId: 'ferni' } as never) as {
    execute: (a: unknown, o: unknown) => Promise<unknown>;
  };
  return String(await tool.execute({ contact: 'Mia' }, { ctx: { session }, toolCallId: callId }));
}

beforeEach(() => {
  vi.stubEnv('INTERRUPT_TRACE', 'off');
  vi.stubEnv('NAME_GUEST_NAMES_OWNER', 'on');
  vi.stubEnv('NAME_CAPTURE_STRICT', 'on');
  vi.stubEnv('ROOM_GUESTS', 'off');
  vi.stubEnv('OUTREACH_SERVER_CONFIRM', 'off');
  vi.stubEnv('CALL_CONSENT_CLASSIFIER', 'off');
});
afterEach(() => vi.unstubAllEnvs());

describe('the live call hands the confirm gate its reason', () => {
  it('a guest on an app call: the refusal names the guest and asks for the owner', async () => {
    const session = liveCall('wiring-1');
    roomGuestsNote(session, 'Hey Ferni, this is Raj, a friend of Sam.');
    const out = await send(session, 'w1');
    expect(out).toMatch(/^Nothing was sent: someone other than Sam may be on the line/);
    expect(out).toContain('"Before I send that, am I talking to Sam?"');
    expect(sent).not.toHaveBeenCalled();
  });

  it('the owner dictating a message is not refused', async () => {
    const session = liveCall('wiring-2');
    roomGuestsNote(session, "Text Mia that Sam's running late.");
    const out = await send(session, 'w2');
    expect(out).not.toMatch(/^Nothing was sent/);
    expect(out).toContain('Text Mia: running late');
  });

  it('a phone caller is noted on joining, before any words: inbound and placed calls are never asked', async () => {
    const joins = [
      ['inbound', { kind: ParticipantKind.SIP, identity: 'sip_+15550100123' }],
      ['placed', { kind: ParticipantKind.SIP, identity: 'phone_call-7' }],
    ] as const;
    const calls = joins.map(async ([kind, participant]) => {
      const id = `wiring-phone-${kind}`;
      noteCallerJoined({ participant, room: new EventEmitter(), sessionId: id });
      expect({ kind, phone: isPhoneListener(id) }).toEqual({ kind, phone: true });
      const session = liveCall(id); // a signed-in dispatch, then the caller's first words
      roomGuestsNote(session, 'Hey Ferni, this is Raj, a friend of Sam.');
      const asked = await send(session, `w3-${kind}-1`);
      roomGuestsNote(session, "Yes, it's me.");
      const after = await send(session, `w3-${kind}-2`);
      expect({ kind, asks: asked.includes('am I talking to') }).toEqual({ kind, asks: false });
      expect({ kind, refused: /^Nothing was sent/.test(after) }).toEqual({ kind, refused: true });
    });
    await Promise.all(calls); // each call is its own session: no order between them
    expect(sent).not.toHaveBeenCalled();
  });

  /** A call Ferni placed, signed-in dispatch, no phone caller noted: asked, then "yes, it's me". */
  async function placedCall(flag: 'off' | 'on') {
    vi.stubEnv('PLACED_CALL_NOT_OWNER_PROOF', flag);
    const id = `wiring-placed-${flag}`;
    const session = liveCall(id, 'proactive_outreach');
    roomGuestsNote(session, 'Hey Ferni, this is Raj, a friend of Sam.');
    const asked = await send(session, `w4-${flag}-1`);
    roomGuestsNote(session, "Yes, it's me.");
    const after = await send(session, `w4-${flag}-2`);
    const asks = asked.includes('am I talking to');
    return {
      flag,
      phone: isPhoneListener(id),
      asks,
      refused: /^Nothing was sent/.test(after),
      guest: hasGuests(id),
    };
  }

  it('a call Ferni placed is never asked and a yes never clears the guest, whatever PLACED_CALL_NOT_OWNER_PROOF says', async () => {
    const off = await placedCall('off'); // the flag's default, and unset in dev and prod
    const on = await placedCall('on');
    for (const row of [off, on]) {
      expect(row).toEqual({
        flag: row.flag,
        phone: false,
        asks: false,
        refused: true,
        guest: true,
      });
    }
    expect(sent).not.toHaveBeenCalled();
  });
});
