/**
 * OWNER_MESSAGE_CALLS_LIVE: a one-way message call to the account's own
 * verified phone rings with the persona's live agent instead of a recorded line.
 * Anyone else, flag off, or no SIP: null, and the caller plays its recording.
 * A live dial that fails outright falls back to the recording.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const OWNER = '+15555550123';
let ringable = true;
const canRingLive = vi.fn(async (_uid: string, phone: string) => ringable && phone === OWNER);
vi.mock('../live-agent-call.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  canRingLive: (uid: string, phone: string) => canRingLive(uid, phone),
}));
let outcome: 'answered' | 'no_answer' | 'failed' = 'answered';
const placeSelfCall = vi.fn(async () => outcome);
vi.mock('../proactive-channels/self-call.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  placeSelfCall: (...a: unknown[]) => placeSelfCall(...(a as [])),
}));

const { ringOwnerLive } = await import('../owner-message-call.js');

const call = { toPhone: '(555) 555-0123', message: 'Your 3pm call with Dana Reyes', personaId: 'ferni', userId: 'uid-1' }; // prettier-ignore
const settle = async (): Promise<void> => {
  await new Promise<void>((r) => {
    setTimeout(r, 0);
  });
};

beforeEach(() => {
  ringable = true;
  outcome = 'answered';
  placeSelfCall.mockClear();
  canRingLive.mockClear();
  process.env.OWNER_MESSAGE_CALLS_LIVE = 'on';
});
afterEach(() => {
  delete process.env.OWNER_MESSAGE_CALLS_LIVE;
});

describe('OWNER_MESSAGE_CALLS_LIVE=on', () => {
  it('rings the owner live as the persona, with the message as why he called', async () => {
    const replay = vi.fn(async () => undefined);
    const res = await ringOwnerLive(call, replay);
    await settle();
    expect(res).toMatchObject({ success: true, live: true });
    expect(placeSelfCall).toHaveBeenCalledTimes(1);
    const [uid, phone, trigger, , persona] = placeSelfCall.mock.calls[0] as unknown as [string, string, { kind: string; reason: string }, unknown, string]; // prettier-ignore
    expect([uid, phone, persona]).toEqual(['uid-1', OWNER, 'ferni']);
    expect(trigger.kind).toBe('reminder');
    expect(trigger.reason).toContain('Your 3pm call with Dana Reyes');
    expect(replay).not.toHaveBeenCalled();
  });

  it('plays the recording instead when the live dial fails outright', async () => {
    outcome = 'failed';
    const replay = vi.fn(async () => undefined);
    await ringOwnerLive(call, replay);
    await settle();
    expect(replay).toHaveBeenCalledTimes(1);
  });

  it('plays the recording instead when the live dial throws', async () => {
    placeSelfCall.mockRejectedValueOnce(new Error('LiveKit unreachable'));
    const replay = vi.fn(async () => undefined);
    await ringOwnerLive(call, replay);
    await settle();
    expect(replay).toHaveBeenCalledTimes(1);
  });

  it('does not replay on no answer (the recording would ring them twice)', async () => {
    outcome = 'no_answer';
    const replay = vi.fn(async () => undefined);
    await ringOwnerLive(call, replay);
    await settle();
    expect(replay).not.toHaveBeenCalled();
  });

  it('leaves anyone but the owner to the recording', async () => {
    const res = await ringOwnerLive({ ...call, toPhone: '+15555550199' }, vi.fn());
    expect(res).toBeNull();
    expect(placeSelfCall).not.toHaveBeenCalled();
  });

  it('leaves a call with no account, or no SIP, to the recording', async () => {
    expect(await ringOwnerLive({ ...call, userId: undefined }, vi.fn())).toBeNull();
    ringable = false;
    expect(await ringOwnerLive(call, vi.fn())).toBeNull();
    expect(placeSelfCall).not.toHaveBeenCalled();
  });
});

describe('OWNER_MESSAGE_CALLS_LIVE off', () => {
  it('never rings live, even the owner', async () => {
    delete process.env.OWNER_MESSAGE_CALLS_LIVE;
    expect(await ringOwnerLive(call, vi.fn())).toBeNull();
    expect(canRingLive).not.toHaveBeenCalled();
    expect(placeSelfCall).not.toHaveBeenCalled();
  });
});
