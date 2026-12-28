/**
 * Which number "call my mom" rings when the stores disagree. Owner ruling 2026-12-15 (#5240): a
 * saved number wins. Order: the person's contact.phone, then the legacy saved contact's number,
 * then, only when neither exists, a number captured in conversation (attributes.phone).
 *
 * Drives the telephony definitions through a ToolRegistry (register() applies the gate), the real
 * callOnBehalf tool, findContact, call-confirm and the consent window, as
 * call-readback-saved-name.test.ts does, so every row also proves the read-back fires before
 * anything rings and the yes dials exactly the number read back. Mocked only at the edges:
 * LiveKit (SipClient rings a phone), fetch, the two contact stores, and the two consent models.
 * CONTACT_SAVE_ON_YES is off throughout. Every number is fictional.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sip = vi.hoisted(() => ({
  createSipParticipant: vi.fn(async (..._args: unknown[]) => ({ participantId: 'PA_test' })),
  createRoom: vi.fn(async () => ({})),
  createDispatch: vi.fn(async () => ({})),
}));
/** What each store holds for Mom: entity contact.phone, entity attributes.phone, legacy row. */
const mom = vi.hoisted(() => ({
  contact: '' as string,
  captured: '' as string,
  legacy: '' as string,
}));
const entityStore = vi.hoisted(() => ({
  isEntityStoreReady: vi.fn(() => true),
  findContactForTelephony: vi.fn(async (_u: string, _q: string, opts?: { captured?: boolean }) => {
    const phone = mom.contact || (opts?.captured ? mom.captured : '');
    return phone ? { name: 'Mom', phone, relationship: 'mom' } : null;
  }),
}));

vi.mock('livekit-server-sdk', () => ({
  SipClient: class {
    createSipParticipant = sip.createSipParticipant;
  },
  RoomServiceClient: class {
    createRoom = sip.createRoom;
    listParticipants = vi.fn(async () => [{ kind: 4 }]); // the agent is in (agent-join.ts)
  },
  AgentDispatchClient: class {
    createDispatch = sip.createDispatch;
  },
}));
vi.mock('../../../../services/contacts/contact-relationship-service.js', () => {
  const rows = () =>
    mom.legacy
      ? [{ id: 'c-mom', name: 'Mom', phone: mom.legacy, relationship: 'family', notes: 'my mom' }]
      : [];
  return {
    searchContacts: vi.fn(async () => rows()),
    getContacts: vi.fn(async () => rows()),
    upsertContact: vi.fn(async () => undefined),
  };
});
vi.mock('../../../../memory/entity-store/integration.js', () => entityStore);
vi.mock('../../../../services/global-services.js', () => ({ getGlobalServicesSync: () => null }));

import { ToolRegistry } from '../../../registry/index.js';
import type { ToolContext } from '../../../registry/types.js';
import { setConsentAsk } from '../../communication/outreach/consent-judge.js';
import { setReadBackAsk } from '../../communication/outreach/consent-readback.js';
import { outreachConfirmListeners } from '../../communication/outreach/outreach-confirm.js';
import {
  alwaysReadBack,
  alwaysYes,
} from '../../communication/outreach/__tests__/consent-call-harness.js';
import { getTelephonyToolDefinitions } from '../index.js';

const CALL_MOM = { contactQuery: 'my mom', purpose: 'say happy birthday' };
const NOT_YET =
  'NOT SENT YET. Read this to the caller word for word and ask if you should go ahead:';
const fetchSpy = vi.fn(async () => new Response('{}'));
const dialed = () => sip.createSipParticipant.mock.calls.map((c) => c[1]);

function liveCall() {
  const registry = new ToolRegistry();
  for (const def of getTelephonyToolDefinitions()) registry.register(def);
  const ctx: ToolContext = { userId: 'user-1', agentId: 'ferni', agentDisplayName: 'Ferni' };
  const session = { agentState: 'listening' };
  const on = outreachConfirmListeners(session, () => true);
  const callOnBehalf = registry.get('callOnBehalf');
  if (!callOnBehalf) throw new Error('callOnBehalf is not registered');
  return {
    call: async (args: Record<string, unknown>, callId: string) => {
      const tool = callOnBehalf.create(ctx);
      const out = await tool.execute(args, { ctx: { session }, toolCallId: callId });
      on.onToolsExecuted({ functionCalls: [{ callId }] });
      return String(out);
    },
    caller: (text: string) => on.onTranscript({ transcript: text, isFinal: true }),
    ferni: (text: string) =>
      on.onItemAdded({ item: { role: 'assistant', type: 'message', textContent: text } }),
  };
}

/** "Call my mom": the read-back, then the caller's yes. Returns what was read back. */
async function callMomAndSayYes(): Promise<string> {
  const call = liveCall();
  const readBack = await call.call(CALL_MOM, 'c1');
  expect(dialed()).toEqual([]); // nothing rings before the yes
  call.ferni('Okay, a call to Mom to say happy birthday. Should I go ahead?');
  call.caller('Yes, go ahead.');
  await call.call(CALL_MOM, 'c2');
  return readBack;
}

describe('findContact precedence: a saved number wins, a captured one rings only alone', () => {
  beforeEach(() => {
    for (const [k, v] of Object.entries({
      SIP_TRUNK_ID: 'ST_test',
      LIVEKIT_URL: 'wss://livekit.test',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      TWILIO_ACCOUNT_SID: 'AC_test',
      TWILIO_AUTH_TOKEN: 'token',
      TWILIO_PHONE_NUMBER: '+15550000000',
      CALL_HOURS_GUARD: 'off',
      OUTBOUND_CONFIRM: '',
      CONTACT_SAVE_ON_YES: '',
      CONTACT_PICK_V2: '',
      CALL_READBACK_SAVED_NAME_ONLY: 'off',
    }))
      vi.stubEnv(k, v);
    vi.stubGlobal('fetch', fetchSpy);
    setReadBackAsk(alwaysReadBack);
    setConsentAsk(alwaysYes);
    Object.assign(mom, { contact: '', captured: '', legacy: '' });
  });

  afterEach(() => {
    setReadBackAsk(undefined);
    setConsentAsk(undefined);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('P1 only a captured attributes.phone: it is read back, and the yes dials it', async () => {
    mom.captured = '+18015550155';
    const readBack = await callMomAndSayYes();
    expect(readBack).toContain(`${NOT_YET} a call to Mom at 801-555-0155`);
    expect(dialed()).toEqual(['+18015550155']);
  });

  it('P2 a legacy saved number and a different captured one: the saved one rings', async () => {
    Object.assign(mom, { legacy: '(801) 555-0177', captured: '+18015550155' });
    const readBack = await callMomAndSayYes();
    expect(readBack).toContain(`${NOT_YET} a call to Mom at 801-555-0177`);
    expect(readBack).not.toContain('0155');
    expect(dialed()).toEqual(['+18015550177']);
  });

  it('P3 a saved contact.phone: unchanged, it rings over both other stores', async () => {
    Object.assign(mom, {
      contact: '+18015550142',
      legacy: '(801) 555-0177',
      captured: '+18015550155',
    });
    const readBack = await callMomAndSayYes();
    expect(readBack).toContain(`${NOT_YET} a call to Mom at 801-555-0142`);
    expect(dialed()).toEqual(['+18015550142']);
    // The entity store answered first: the captured number was never asked for.
    for (const [, , opts] of entityStore.findContactForTelephony.mock.calls) {
      expect(opts?.captured).not.toBe(true);
    }
  });

  it('P4 no number in any store: nothing is read back or dialed', async () => {
    const out = await liveCall().call(CALL_MOM, 'c1');
    expect(out).not.toContain('NOT SENT YET');
    expect(dialed()).toEqual([]);
  });
});
