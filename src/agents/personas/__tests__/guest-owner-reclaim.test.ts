/**
 * GUEST_OWNER_RECLAIM (kill switch, default on), with NAME_GUEST_NAMES_OWNER on.
 *
 * Prod 2026-12-13: on the owner's own signed-in app call, one line that named the
 * owner in the third person while dictating a message put a "guest" on the line,
 * and every later send was refused with a generic "they aren't on the line", which
 * Ferni voiced as "I can't make phone calls". Names here are fictional: the account
 * is Sam's, the guest is Raj, the message goes to Mia.
 *
 * Drives the real room (roomGuestsNote, as turn-request.ts runs it each turn), the
 * real owner check (speakerIsAccountOwner) and the real confirm gate
 * (withOutreachConfirmation) as installLiveCallBehaviors wires it, with its reason for
 * the refusal. Only the sent action is a stub.
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ToolDefinition } from '../../../tools/registry/types.js';
import { withOutreachConfirmation } from '../../../tools/domains/communication/outreach/outreach-confirm.js';
import {
  installLiveCallBehaviors,
  speakerIsAccountOwner,
} from '../../multi-agent/live-call-behaviors.js';
import { notePhoneListener } from '../../shared/performance/phone-voice-profile.js';
import {
  rememberCallerRecognition,
  rememberDispatchIdentity,
  type CallerRecognition,
} from '../../voice-agent-entry/caller-recognition.js';
import { nameCorrectionNote } from '../name-correction.js';
import { hasGuests, roomGuestsNote } from '../room-guests.js';

vi.mock('../../../memory/firestore-store.js', () => ({
  getFirestoreStore: () => ({ atomicProfileUpdate: vi.fn(async () => null) }),
}));
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const l: Record<string, unknown> = {};
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) l[level] = vi.fn();
  l.child = () => l;
  return { ...real, getLogger: () => l, createLogger: () => l, safeLog: () => l };
});

const DICTATION = [
  'Say Sam says hi.',
  'Tell her Sam will be late tonight.',
  "Text Mia that Sam's running late.",
  'Send her a message from Sam.',
  'Write back: see you soon, love, Sam',
];
const GUESTS = [
  'Hey Ferni, this is Raj, a friend of Sam.',
  'How do I impress Sam?',
  "I'm Raj, Sam's coworker.",
  'Can you remind Sam to call me back?',
  'Say hi to Sam for me.',
];
const SPOKEN = /"([^"]*)"/;
// Main's refusal (kept with the reclaim off), and the minute in which a yes counts.
const NOT_OWNER_BEFORE =
  "Nothing was sent: only the account owner can confirm this, and they aren't on the line.";
const OWNER_YES_WINDOW_MS = 60_000;

let seq = 0;
interface Call {
  agentState: string;
  userData: {
    userId: string;
    userName: string;
    services: { sessionId: string; userProfile: { name: string; preferredName: string } };
  };
}
/** A live call on Sam's account; `app` makes it a signed-in app session (web_auth dispatch). */
function samCall(app = true): { session: Call; id: string } {
  const id = `reclaim-${++seq}`;
  const session: Call & Record<string, unknown> = {
    on: () => undefined,
    interrupt: vi.fn(),
    clearUserTurn: vi.fn(),
    generateReply: vi.fn(),
    currentAgent: {},
    agentState: 'listening',
    userData: {
      userId: 'user-1',
      userName: 'Sam',
      services: { sessionId: id, userProfile: { name: 'Sam Rivera', preferredName: 'Sam' } },
    },
  };
  if (app) rememberDispatchIdentity(id, 'web_auth');
  roomGuestsNote(session, 'Hi Ferni.'); // the call's first turn: its starting name
  return { session, id };
}

/** A caller turn as turn-request.ts runs it: the room, then name-correction (the call's name). */
function turn(call: { session: Call }, words: string): void {
  roomGuestsNote(call.session, words);
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'assistant', content: 'Hey Sam!' });
  ctx.addMessage({ role: 'user', content: words });
  const deps = {
    persist: vi.fn(async () => undefined),
    verifiedOwner: () => true,
    outbound: () => false,
  };
  nameCorrectionNote(ctx, call.session, words, process.env, deps);
}

const sent = vi.fn(async () => 'sent');
const DEF: ToolDefinition = {
  id: 'reclaimTestSend',
  name: 'Reclaim Test Send',
  description: '',
  domain: 'communication',
  create: () => ({ description: '', execute: sent }),
};
const GATED = withOutreachConfirmation(DEF, {
  prepare: async (args) => ({ args, readBack: 'Text Mia: running late' }),
});

/** The live call's behaviors (the confirm gate among them), and one send through the gate. */
function confirmGate(call: { session: Call; id: string }) {
  installLiveCallBehaviors({
    session: call.session as never,
    sessionWithEvents: call.session as never,
    sessionEventHandlers: [],
    cleanupFunctions: [],
    sessionId: call.id,
    userId: 'user-1',
  });
  let n = 0;
  return async (): Promise<string> => {
    const tool = GATED.create({ userId: 'user-1', agentId: 'ferni' } as never) as {
      execute: (a: unknown, o: unknown) => Promise<unknown>;
    };
    const opts = { ctx: { session: call.session }, toolCallId: `${call.id}-c${++n}` };
    return String(await tool.execute({ contact: 'Mia' }, opts));
  };
}

beforeEach(() => {
  vi.stubEnv('NAME_GUEST_NAMES_OWNER', 'on');
  vi.stubEnv('NAME_CAPTURE_STRICT', 'on');
  vi.stubEnv('NAME_CORRECTION', 'on');
  vi.stubEnv('ROOM_GUESTS', 'off');
  vi.stubEnv('CALL_CONSENT_CLASSIFIER', 'off');
  vi.stubEnv('OUTREACH_SERVER_CONFIRM', 'off');
  vi.stubEnv('INTERRUPT_TRACE', 'off');
  sent.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('GUEST_OWNER_RECLAIM on (its default)', () => {
  it('R1: the owner dictating a message that names them is not a guest', () => {
    for (const line of DICTATION) {
      const call = samCall();
      roomGuestsNote(call.session, line);
      expect({ line, guest: hasGuests(call.id) }).toEqual({ line, guest: false });
      expect(speakerIsAccountOwner(call.id)).toBe(true);
    }
  });

  it('R2: a real guest still blocks every send', async () => {
    for (const line of GUESTS) {
      const call = samCall();
      roomGuestsNote(call.session, line);
      expect({ line, guest: hasGuests(call.id) }).toEqual({ line, guest: true });
      expect(speakerIsAccountOwner(call.id)).toBe(false);
    }
    const call = samCall();
    const send = confirmGate(call);
    roomGuestsNote(call.session, GUESTS[0]);
    expect(await send()).toMatch(/^Nothing was sent: someone other than Sam may be on the line/);
    expect(sent).not.toHaveBeenCalled();
  });

  it("R3: on an app session the owner's yes to the asked question clears the guest", async () => {
    const call = samCall();
    const send = confirmGate(call);
    turn(call, GUESTS[0]);
    expect(call.session.userData.userName).toBe('Raj'); // this call's name, from the guest
    const refused = await send();
    expect(refused.match(SPOKEN)?.[1]).toBe('Before I send that, am I talking to Sam?');
    turn(call, "Yes, it's me.");
    expect(hasGuests(call.id)).toBe(false);
    expect(speakerIsAccountOwner(call.id)).toBe(true);
    expect(call.session.userData.userName).toBe('Sam'); // the call's own name again
    const next = await send(); // past the owner check: the read-back, waiting for the yes
    expect(next).not.toMatch(/^Nothing was sent/);
    expect(next).toContain('Text Mia: running late');
    expect(sent).not.toHaveBeenCalled();
  });

  it('R3: a no, a "not him", or a yes after the minute leaves it locked', async () => {
    const answers = ['No.', 'Not him, sorry.', "Yes, but I'm not Sam."].map(async (answer) => {
      const call = samCall();
      const send = confirmGate(call);
      roomGuestsNote(call.session, GUESTS[1]);
      await send();
      roomGuestsNote(call.session, answer);
      expect({ answer, owner: speakerIsAccountOwner(call.id) }).toEqual({ answer, owner: false });
    });
    await Promise.all(answers); // each answer on its own call: no order between them
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 13, 2) });
    const call = samCall();
    const send = confirmGate(call);
    roomGuestsNote(call.session, GUESTS[1]);
    await send();
    vi.setSystemTime(Date.now() + OWNER_YES_WINDOW_MS + 1);
    roomGuestsNote(call.session, 'Yes.');
    expect(speakerIsAccountOwner(call.id)).toBe(false);
  });

  it('R4: a phone call never clears a guest and is never asked', async () => {
    vi.stubEnv('PLACED_CALL_NOT_OWNER_PROOF', 'on');
    const known = { status: 'known', attestation: 'A', userId: 'user-1', name: 'Sam' };
    const phones: Array<[string, (id: string) => void]> = [
      ['recognised caller', (id) => rememberCallerRecognition(id, known as CallerRecognition)],
      ['phone caller in the room', (id) => notePhoneListener(id, { identity: 'sip_caller' })],
      [
        'Ferni placed it',
        (id) => rememberDispatchIdentity(id, 'web_auth', '{"type":"proactive_outreach"}'),
      ],
      ['no dispatch', () => undefined],
    ];
    const calls = phones.map(async ([kind, phone]) => {
      const call = samCall(kind === 'phone caller in the room');
      phone(call.id);
      const send = confirmGate(call);
      roomGuestsNote(call.session, GUESTS[1]);
      const refused = await send();
      expect({ kind, asks: /am I talking to/.test(refused) }).toEqual({ kind, asks: false });
      expect(refused.match(SPOKEN)?.[1]).toBe(
        'Someone else may be on the line, so Sam can send that from the app.'
      );
      roomGuestsNote(call.session, "Yes, it's me.");
      expect({ kind, guest: hasGuests(call.id) }).toEqual({ kind, guest: true });
      expect(speakerIsAccountOwner(call.id)).toBe(false);
    });
    await Promise.all(calls); // each kind on its own call: no order between them
  });

  it('R5: the refusal names the reason, and what Ferni says is plain speech', async () => {
    const app = samCall();
    const sendApp = confirmGate(app);
    roomGuestsNote(app.session, GUESTS[0]);
    const phone = samCall(false);
    const sendPhone = confirmGate(phone);
    roomGuestsNote(phone.session, GUESTS[0]);
    const unverified = samCall(false); // no guest, no proof: the owner check alone
    const sendUnverified = confirmGate(unverified);
    const replies = [await sendApp(), await sendPhone(), await sendUnverified()];
    for (const reply of replies) {
      const spoken = reply.match(SPOKEN)?.[1] ?? '';
      expect(spoken).not.toBe('');
      expect(spoken).not.toMatch(/[[\]]|can't|cannot|unable/i);
      expect(reply).not.toContain("aren't on the line");
      expect(reply).toContain("Don't say you can't make calls or send messages.");
    }
    expect(replies[0]).toContain('may be on the line');
    expect(replies[1]).toContain('may be on the line');
    expect(replies[2]).toMatch(/^Nothing was sent: only the account owner can confirm this/);
    expect(replies[2]).not.toContain('may be on the line');
  });

  it('R6: after a clear, a new guest cue locks the call again', async () => {
    const call = samCall();
    const send = confirmGate(call);
    roomGuestsNote(call.session, GUESTS[1]);
    await send();
    roomGuestsNote(call.session, 'Yeah, this is Sam.');
    expect(speakerIsAccountOwner(call.id)).toBe(true);
    roomGuestsNote(call.session, GUESTS[0]);
    expect(hasGuests(call.id)).toBe(true);
    expect(speakerIsAccountOwner(call.id)).toBe(false);
    expect(await send()).toMatch(/may be on the line/);
  });
});

describe('R0: GUEST_OWNER_RECLAIM off is main', () => {
  it('dictation is a guest, the refusal is the old line, and a yes clears nothing', async () => {
    vi.stubEnv('GUEST_OWNER_RECLAIM', 'off');
    for (const line of DICTATION) {
      const call = samCall();
      roomGuestsNote(call.session, line);
      expect({ line, guest: hasGuests(call.id) }).toEqual({ line, guest: true });
    }
    const call = samCall();
    const send = confirmGate(call);
    roomGuestsNote(call.session, DICTATION[0]);
    expect(await send()).toBe(NOT_OWNER_BEFORE);
    roomGuestsNote(call.session, "Yes, it's me.");
    expect(speakerIsAccountOwner(call.id)).toBe(false);
  });
});
