/**
 * Group conversations log participant ids, never a participant's name (#4978 part g). The real
 * participant registry, turn-taking engine and conference call manager run with a fictional
 * name, and every log call is recorded. The Twilio answer URL carries the name too, so the
 * dial log leaves it out. One row makes the consent lookup throw, so its error line is logged.
 */
import type { Room } from '@livekit/rtc-node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  calls: [] as Array<{ level: string; fields: unknown; msg?: string }>,
  create: vi.fn(async (_opts: unknown) => ({ sid: 'CA_test_1' })),
  refusal: vi.fn(async (..._args: unknown[]): Promise<string | null> => null),
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown, msg?: string): void => {
      h.calls.push({ level, fields, msg });
    };
  const logger = {
    trace: record('trace'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    fatal: record('fatal'),
    child: () => logger,
  };
  return { ...real, getLogger: () => logger, createLogger: () => logger };
});
// Consent and holds have their own tests; here the call may ring.
vi.mock('../../../services/messaging/consent-reach.js', () => ({
  thirdPartyRefusal: (...args: unknown[]) => h.refusal(...args),
}));
vi.mock('../../../services/communication-service.js', () => ({
  directSendHeld: async () => false,
}));

const { ParticipantRegistry, createExternalParticipant } =
  await import('../participant-registry.js');
const { TurnTakingEngine, DEFAULT_TURN_TAKING_CONFIG } = await import('../turn-taking.js');
const { ConferenceCallManager } = await import('../conference-call-manager.js');
type Manager = ConstructorParameters<typeof ConferenceCallManager>[0]['manager'];

const NAME = 'Odalys Fenwick';
const PHONE = '+18015550142';
const GUEST = { phoneNumber: PHONE, name: NAME, announceToRoom: false };

function expectNoName(): void {
  expect(h.calls.length).toBeGreaterThan(0);
  for (const c of h.calls) expect(JSON.stringify(c)).not.toContain('Odalys');
  for (const c of h.calls) expect(JSON.stringify(c)).not.toContain('Fenwick');
}

beforeEach(() => {
  h.calls.length = 0;
  h.create.mockClear();
  h.refusal.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = String(input);
      if (url.endsWith('/Calls.json')) {
        const params =
          init?.body instanceof URLSearchParams
            ? Object.fromEntries(init.body.entries())
            : String(init?.body ?? '');
        const created = await h.create(params);
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('group conversation logs carry no participant name', () => {
  it('the registry: a participant added and removed', () => {
    const registry = new ParticipantRegistry('session-1');
    const guest = createExternalParticipant(PHONE, 'CA_1', NAME, 'friend');
    registry.add(guest);
    registry.remove(guest.id, 'left');
    expect(h.calls.map((c) => c.msg)).toEqual(
      expect.arrayContaining(['Participant added', 'Participant removed'])
    );
    expectNoName();
  });

  it('turn-taking: a participant starts and stops speaking', () => {
    const guest = createExternalParticipant(PHONE, 'CA_1', NAME, 'friend');
    const engine = new TurnTakingEngine({
      roomId: 'room-1',
      sessionId: 'session-1',
      mode: 'conference_call',
      participants: new Map([[guest.id, guest]]),
      initiatorId: 'user-1',
      turnTaking: DEFAULT_TURN_TAKING_CONFIG,
      transcript: [],
      startedAt: new Date(),
    });
    engine.onSpeakingStart(guest.id);
    engine.onSpeakingEnd(guest.id);
    engine.destroy();
    expect(h.calls.map((c) => c.msg)).toEqual(
      expect.arrayContaining(['Speaking started', 'Speaking ended'])
    );
    expectNoName();
  });

  it('a conference call: dialled through Twilio, answered, then removed', async () => {
    const participants = new Map();
    const manager = {
      getConversation: () => ({ participants }),
      removeParticipant: vi.fn(),
    } as unknown as Manager;
    const conference = new ConferenceCallManager({
      room: { name: 'room-1' } as unknown as Room,
      sessionId: 'session-1',
      userId: 'riley-test-01',
      webhookBaseUrl: 'https://hooks.example.test',
      twilio: { accountSid: 'AC_test', authToken: 'test-token', phoneNumber: '+18015550100' },
      manager,
    });
    const added = await conference.addParticipant(GUEST);
    expect(added).toMatchObject({ success: true, callSid: 'CA_test_1' });
    // The answer URL still greets the guest by name; only the log leaves it out.
    expect(JSON.stringify(h.create.mock.calls[0])).toContain('Odalys');

    conference.handleCallStatusUpdate('CA_test_1', 'in-progress');
    expect(await conference.removeParticipant(String(added.participantId), 'done')).toBe(true);

    const msgs = h.calls.map((c) => c.msg);
    for (const m of [
      '📞 Adding participant to conference',
      '📞 Initiating Twilio call',
      '📞 Twilio call created',
      '📞 Call initiated',
      '📞 Call status update',
      '📞 Removing participant from conference',
    ])
      expect(msgs).toContain(m);
    expectNoName();
  });

  it('a conference call that fails to dial logs no name', async () => {
    h.create.mockRejectedValueOnce(new Error('twilio down'));
    const conference = new ConferenceCallManager({
      room: { name: 'room-1' } as unknown as Room,
      sessionId: 'session-1',
      userId: 'riley-test-01',
      webhookBaseUrl: 'https://hooks.example.test',
      twilio: { accountSid: 'AC_test', authToken: 'test-token', phoneNumber: '+18015550100' },
      manager: { removeParticipant: vi.fn() } as unknown as Manager,
    });
    expect(await conference.addParticipant(GUEST)).toMatchObject({
      success: false,
    });
    expectNoName();
  });

  it('a consent lookup that throws logs the error, never the name', async () => {
    h.refusal.mockRejectedValueOnce(new Error('consent store unavailable'));
    const conference = new ConferenceCallManager({
      room: { name: 'room-1' } as unknown as Room,
      sessionId: 'session-1',
      userId: 'riley-test-01',
      webhookBaseUrl: 'https://hooks.example.test',
      twilio: { accountSid: 'AC_test', authToken: 'test-token', phoneNumber: '+18015550100' },
      manager: { removeParticipant: vi.fn() } as unknown as Manager,
    });
    expect(await conference.addParticipant(GUEST)).toMatchObject({
      success: false,
      error: 'Failed to initiate call',
    });
    expect(h.create).not.toHaveBeenCalled();
    // The error line fired (a missing line fails here, not silently below).
    const failed = h.calls.find((c) => c.msg === '📞 Failed to add participant');
    expect(failed?.fields).toEqual(
      expect.objectContaining({ error: expect.stringContaining('consent store unavailable') })
    );
    expectNoName();
  });
});
