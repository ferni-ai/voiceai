/**
 * callWithPersonaVoice asks owner-message-call.ts first: a live ring returns
 * without any Twilio call; otherwise (null) the recorded call goes out as before.
 * Its fallback replays with live: false, so it never loops back into a live ring.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.TWILIO_ACCOUNT_SID = 'AC_test';
process.env.TWILIO_AUTH_TOKEN = 't';
process.env.TWILIO_PHONE_NUMBER = '+15555550100';

vi.mock('../persona-call-refusal.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  personaCallRefusal: async () => null,
}));
const twilioCall = vi.fn(async () => ({ ok: true, sid: 'CA_recorded' }));
vi.mock('../../outreach/delivery/index.js', () => ({ initiateGatedTwilioCall: twilioCall }));
type Replay = () => Promise<unknown>;
let liveResult: unknown = null;
const ringOwnerLive = vi.fn(async (_call: unknown, _replay: Replay) => liveResult);
vi.mock('../../outreach/owner-message-call.js', () => ({
  ringOwnerLive: (c: unknown, r: Replay) => ringOwnerLive(c, r),
}));

const { callWithPersonaVoice } = await import('../voice-call.js');

beforeEach(() => {
  liveResult = null;
  twilioCall.mockClear();
  ringOwnerLive.mockClear();
});

describe('callWithPersonaVoice and the owner live ring', () => {
  it('a live ring places no recorded call', async () => {
    liveResult = { success: true, message: 'Calling you now, live.', usedCartesiaVoice: true, live: true }; // prettier-ignore
    const res = await callWithPersonaVoice('+15555550123', 'Your 3pm', 'ferni', {
      ownerUid: 'uid-1',
    });
    expect(res).toMatchObject({ live: true });
    expect(ringOwnerLive.mock.calls[0]?.[0]).toMatchObject({ userId: 'uid-1', personaId: 'ferni' });
    expect(twilioCall).not.toHaveBeenCalled();
  });

  it('no live ring: the recorded call goes out', async () => {
    const res = await callWithPersonaVoice('+15555550199', 'Hello', 'ferni', { ownerUid: 'uid-1' });
    expect(res.callSid).toBe('CA_recorded');
    expect(twilioCall).toHaveBeenCalledTimes(1);
  });

  it('the fallback replay skips the live ring and plays the recording', async () => {
    liveResult = { success: true, live: true };
    await callWithPersonaVoice('+15555550123', 'Your 3pm', 'ferni', { ownerUid: 'uid-1' });
    const replay = ringOwnerLive.mock.calls[0]?.[1] as Replay;
    ringOwnerLive.mockClear();
    await replay();
    expect(ringOwnerLive).not.toHaveBeenCalled();
    expect(twilioCall).toHaveBeenCalledTimes(1);
  });
});
