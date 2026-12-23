import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sendVoipCoachingRing = vi.fn();
const makeConversationalCall = vi.fn();
const isConversationalCallingConfigured = vi.fn(() => ({ configured: true, missing: [] }));
const heldSender = vi.fn(async () => false);
const sharedHeld = vi.fn(async () => false);
const getFirestoreClient = vi.fn(() => ({
  collection: () => ({
    doc: () => ({
      get: async () => ({
        exists: true,
        data: () => ({
          phoneNumber: '+14155550199',
          displayName: 'Alex Example',
        }),
      }),
    }),
  }),
}));

vi.mock('../../../voip-ring-push.js', () => ({ sendVoipCoachingRing }));
vi.mock('../../../voice/conversational-call-service.js', () => ({
  makeConversationalCall,
  isConversationalCallingConfigured,
}));
vi.mock('../../firestore-persistence.js', () => ({ getFirestoreClient }));
vi.mock('../../checkin-replies.js', () => ({ heldSender }));
vi.mock('../../minor-care-shared-hold.js', () => ({ sharedHeld }));

const { deliverOutreach } = await import('../index.js');

const BASE_OPTS = {
  userId: 'uid-call-1',
  channel: 'call' as const,
  message: 'Checking in on your afternoon focus block.',
  personaId: 'ferni',
};

describe('deliverOutreach call channel VoIP ring fallback', () => {
  const savedFlag = process.env.IOS_VOIP_CALLKIT_RING;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.IOS_VOIP_CALLKIT_RING;
    isConversationalCallingConfigured.mockReturnValue({ configured: true, missing: [] });
    makeConversationalCall.mockResolvedValue({ success: true, callSid: 'CA-call-1' });
  });

  afterEach(() => {
    if (savedFlag === undefined) delete process.env.IOS_VOIP_CALLKIT_RING;
    else process.env.IOS_VOIP_CALLKIT_RING = savedFlag;
  });

  it('flag off: places conversational call exactly as before', async () => {
    sendVoipCoachingRing.mockResolvedValue({ sent: 0, reason: 'flag_off' });
    const res = await deliverOutreach(BASE_OPTS);
    expect(res).toEqual({
      success: true,
      channel: 'call',
      messageId: 'CA-call-1',
      error: undefined,
    });
    expect(makeConversationalCall).toHaveBeenCalledTimes(1);
  });

  it('flag on with ring sent: returns success and skips conversational call', async () => {
    process.env.IOS_VOIP_CALLKIT_RING = 'on';
    sendVoipCoachingRing.mockResolvedValue({ sent: 1, reason: 'sent' });
    const res = await deliverOutreach(BASE_OPTS);
    expect(res).toEqual({ success: true, channel: 'call' });
    expect(makeConversationalCall).not.toHaveBeenCalled();
  });

  it('flag on with no ring sent: falls through to conversational call', async () => {
    process.env.IOS_VOIP_CALLKIT_RING = 'on';
    sendVoipCoachingRing.mockResolvedValue({ sent: 0, reason: 'no_devices' });
    const res = await deliverOutreach(BASE_OPTS);
    expect(res).toEqual({
      success: true,
      channel: 'call',
      messageId: 'CA-call-1',
      error: undefined,
    });
    expect(makeConversationalCall).toHaveBeenCalledTimes(1);
  });

  it('VoIP ring throws: catches error and still falls through to conversational call', async () => {
    process.env.IOS_VOIP_CALLKIT_RING = 'on';
    sendVoipCoachingRing.mockRejectedValue(new Error('firestore unavailable'));
    const res = await deliverOutreach(BASE_OPTS);
    expect(res).toEqual({
      success: true,
      channel: 'call',
      messageId: 'CA-call-1',
      error: undefined,
    });
    expect(makeConversationalCall).toHaveBeenCalledTimes(1);
  });
});
