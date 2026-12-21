import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiPostMock } = vi.hoisted(() => ({
  apiPostMock: vi.fn(),
}));

vi.mock('../../src/utils/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/api.js')>();
  return {
    ...actual,
    apiPost: apiPostMock,
  };
});

import PushNotificationsService from '../../src/services/push-notifications.service.js';

describe('PushNotificationsService unsubscribe API guard', () => {
  beforeEach(() => {
    apiPostMock.mockReset();
  });

  it('keeps browser push subscription intact and returns false when /api/push/unsubscribe returns { ok: false }', async () => {
    const unsubscribeSpy = vi.fn().mockResolvedValue(true);
    const fakeSub = { endpoint: 'https://push.example/sub-1', unsubscribe: unsubscribeSpy };
    const service = new PushNotificationsService();
    const internal = service as unknown as {
      swRegistration: { pushManager: { getSubscription: () => Promise<typeof fakeSub> } };
      subscription: unknown;
      unsubscribeWeb: () => Promise<boolean>;
    };
    internal.swRegistration = { pushManager: { getSubscription: async () => fakeSub } };
    internal.subscription = { endpoint: fakeSub.endpoint };

    apiPostMock.mockResolvedValueOnce({ ok: false, status: 503, error: 'Unavailable' });
    expect(await internal.unsubscribeWeb()).toBe(false);
    expect(unsubscribeSpy).not.toHaveBeenCalled();
    expect(internal.subscription).not.toBeNull();

    apiPostMock.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
    expect(await internal.unsubscribeWeb()).toBe(true);
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    expect(internal.subscription).toBeNull();
  });
});
