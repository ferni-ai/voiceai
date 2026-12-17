import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConciergeRequest } from '../../types.js';

const mockState = vi.hoisted(() => ({
  userPrefs: {
    phone: '+15551234567',
    email: 'user@example.com',
    notificationPrefs: { preferredChannel: 'sms' as 'sms' | 'push' | 'email' },
  },
  sendGatedTwilioMessage: vi.fn(),
  sendGatedEmail: vi.fn(),
  isEmailDeliveryAvailable: vi.fn(() => true),
  sendPushNotification: vi.fn(),
}));

vi.mock('../../../superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({
          exists: true,
          data: () => mockState.userPrefs,
        }),
      }),
    }),
  }),
}));

vi.mock('../../../gated-outbound.js', () => ({
  sendGatedTwilioMessage: (...args: unknown[]) => mockState.sendGatedTwilioMessage(...args),
  sendGatedEmail: (...args: unknown[]) => mockState.sendGatedEmail(...args),
  isEmailDeliveryAvailable: () => mockState.isEmailDeliveryAvailable(),
}));

vi.mock('../../../push-notifications.js', () => ({
  getPushNotificationsService: () => ({
    sendNotification: (...args: unknown[]) => mockState.sendPushNotification(...args),
  }),
}));

import { notifyProgress, notifyRequestComplete } from '../result-notifier.js';

function makeRequest(overrides: Partial<ConciergeRequest> = {}): ConciergeRequest {
  return {
    id: 'req-1',
    userId: 'user-1',
    domain: 'restaurant',
    query: 'Italian near me',
    status: 'completed',
    targets: [],
    results: [
      { targetId: 't1', targetName: 'Pasta Co', success: true, summary: 'Table at 7pm', data: {} },
    ],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as unknown as ConciergeRequest;
}

describe('concierge result-notifier', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.userPrefs = {
      phone: '+15551234567',
      email: 'user@example.com',
      notificationPrefs: { preferredChannel: 'sms' },
    };
    mockState.isEmailDeliveryAvailable.mockReturnValue(true);
    mockState.sendGatedTwilioMessage.mockResolvedValue({ ok: true, sid: 'SM_real_123' });
    mockState.sendGatedEmail.mockResolvedValue({ success: true, messageId: 'email_real_123' });
    mockState.sendPushNotification.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends real gated SMS via sendGatedTwilioMessage and returns real SID', async () => {
    const result = await notifyProgress('user-1', 'discovery_started', 'restaurant', 3);

    expect(result).toEqual({
      success: true,
      channel: 'sms',
      messageId: 'SM_real_123',
    });
    expect(mockState.sendGatedTwilioMessage).toHaveBeenCalledWith({
      to: '+15551234567',
      body: expect.stringContaining('Looking for options now'),
      userId: 'user-1',
    });
  });

  it('returns honest failure (never fake success) when Twilio is not configured', async () => {
    mockState.sendGatedTwilioMessage.mockResolvedValue({ ok: false, notConfigured: true });

    const result = await notifyProgress('user-1', 'discovery_started', 'restaurant', 2);

    expect(result).toEqual({
      success: false,
      channel: 'sms',
      error: 'SMS delivery not configured',
    });
  });

  it('returns honest failure when blocked by ActionGate and falls back to gated email', async () => {
    mockState.sendGatedTwilioMessage.mockResolvedValue({
      ok: false,
      blocked: true,
      error: 'Nothing was sent: outbound actions are paused while we focus on your safety.',
    });

    const result = await notifyRequestComplete(makeRequest());

    expect(mockState.sendGatedTwilioMessage).toHaveBeenCalledTimes(1);
    expect(mockState.sendGatedEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        userId: 'user-1',
        outreachId: 'req-1',
      })
    );
    expect(result).toEqual({
      success: true,
      channel: 'email',
      messageId: 'email_real_123',
    });
  });

  it('reports failure when all channels fail or are blocked', async () => {
    mockState.sendGatedTwilioMessage.mockResolvedValue({
      ok: false,
      blocked: true,
      error: 'Blocked by ActionGate',
    });
    mockState.sendGatedEmail.mockResolvedValue({
      success: false,
      error: 'Blocked by ActionGate',
    });

    const result = await notifyRequestComplete(makeRequest());

    expect(result).toEqual({
      success: false,
      channel: 'sms',
      error: 'All channels failed',
    });
  });
});
