import { describe, it, expect, vi } from 'vitest';
import { fulfillDeliveryIntent } from '../delivery-adapter.js';
import type { ChannelTransport, OutreachTrigger } from '../../types.js';

const VALID_TWILIO_SID = `AC${'0'.repeat(32)}`;

function mockDb(
  updates: Array<Record<string, unknown>>,
  userData?: Record<string, unknown>,
  options?: { getError?: Error }
) {
  return {
    collection: (name: string) => ({
      doc: () => ({
        update: async (data: Record<string, unknown>) => {
          updates.push(data);
        },
        ...(name === 'bogle_users'
          ? {
              get: async () => {
                if (options?.getError) throw options.getError;
                return { exists: Boolean(userData), data: () => userData };
              },
            }
          : {}),
      }),
    }),
  };
}

function makeTrigger(id = 't1'): OutreachTrigger {
  return {
    id,
    userId: 'u1',
    type: 'gentle_nudge',
    priority: 'medium',
    reason: 'checking in on your goal',
    createdAt: new Date(),
    status: 'pending',
  };
}

describe('fulfillDeliveryIntent', () => {
  it('dry-run deliver → status delivered with dryRun true', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const result = await fulfillDeliveryIntent(
      { db: mockDb(updates) as never, projectId: 'test', dryRun: true },
      makeTrigger('t1'),
      { shouldDeliver: true, channel: 'push', delayMinutes: 0, reason: 'ok' }
    );
    expect(result.status).toBe('delivered');
    expect(result.dryRun).toBe(true);
    expect(updates[0]?.status).toBe('delivered');
    expect(updates[0]?.dryRun).toBe(true);
    expect(updates[0]?.deliveryIntent).toBeTruthy();
  });

  it('live (non-dry-run) without configured transport/recipient → status processing, never falsely delivered', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const result = await fulfillDeliveryIntent(
      { db: mockDb(updates) as never, projectId: 'test', dryRun: false, env: {} },
      makeTrigger('t3'),
      { shouldDeliver: true, channel: 'push', delayMinutes: 0, reason: 'ok' }
    );
    expect(result.status).not.toBe('delivered');
    expect(result.status).toBe('processing');
    expect(result.dryRun).toBe(false);
    expect(result.reason).toContain('no push device token');
    expect(updates[0]?.status).toBe('processing');
    expect(updates[0]?.deliveryNote).toBe('intent-recorded-awaiting-channel-send');
  });

  it('live SMS dispatches via Twilio REST API with AbortSignal timeout and marks delivered', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ sid: 'SM_async_123' }), { status: 201 })
    );
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { phone: '+15551234567' }) as never,
        projectId: 'test',
        dryRun: false,
        env: {
          TWILIO_ACCOUNT_SID: VALID_TWILIO_SID,
          TWILIO_AUTH_TOKEN: 'tok',
          TWILIO_PHONE_NUMBER: '+15550009999',
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
      makeTrigger('t-sms'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'preferred' }
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(result).toMatchObject({
      triggerId: 't-sms',
      status: 'delivered',
      dryRun: false,
      channel: 'sms',
      messageId: 'SM_async_123',
    });
    expect(updates[0]?.status).toBe('delivered');
    expect(updates[0]?.messageId).toBe('SM_async_123');
  });

  it('live SMS provider failure sanitizes Twilio error body (no phone/PII persisted)', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const leakedPhone = '+15551234567';
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: 21211,
            message: `The 'To' number ${leakedPhone} is not a valid phone number.`,
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
    );
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { phone: leakedPhone }) as never,
        projectId: 'test',
        dryRun: false,
        env: {
          TWILIO_ACCOUNT_SID: VALID_TWILIO_SID,
          TWILIO_AUTH_TOKEN: 'tok',
          TWILIO_PHONE_NUMBER: '+15550009999',
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
      makeTrigger('t-sms-fail'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'preferred' }
    );

    expect(result.status).toBe('failed');
    expect(result.reason).toBe('twilio sms failed (HTTP 400, code 21211)');
    expect(result.reason).not.toContain(leakedPhone);
    expect(updates[0]?.status).toBe('failed');
    expect(String(updates[0]?.error)).not.toContain(leakedPhone);
  });

  it('rejects malformed Twilio Account SID without invoking fetch', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn();
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { phone: '+15551234567' }) as never,
        projectId: 'test',
        dryRun: false,
        env: {
          TWILIO_ACCOUNT_SID: 'AC123/../../evil',
          TWILIO_AUTH_TOKEN: 'tok',
          TWILIO_PHONE_NUMBER: '+15550009999',
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
      makeTrigger('t-bad-sid'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'preferred' }
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.status).toBe('failed');
    expect(result.reason).toContain('invalid Twilio account SID');
  });

  it('rejects SSRF / non-HTTPS email webhook URLs without invoking fetch', async () => {
    const blockedUrls = [
      'http://hooks.example.com/email',
      'https://169.254.169.254/computeMetadata/v1/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://127.0.0.1/internal',
      'https://localhost/internal',
      'https://10.0.0.5/hook',
      'https://172.16.0.1/hook',
      'https://192.168.1.10/hook',
      'https://[::1]/hook',
      'https://[::ffff:169.254.169.254]/hook',
    ];

    for (const url of blockedUrls) {
      const updates: Array<Record<string, unknown>> = [];
      const fetchMock = vi.fn();
      const result = await fulfillDeliveryIntent(
        {
          db: mockDb(updates, { email: 'user@example.com' }) as never,
          projectId: 'test',
          dryRun: false,
          env: { OUTREACH_EMAIL_WEBHOOK_URL: url },
          fetchImpl: fetchMock as unknown as typeof fetch,
        },
        makeTrigger('t-ssrf'),
        { shouldDeliver: true, channel: 'email', delayMinutes: 0, reason: 'email preferred' }
      );
      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.status).toBe('failed');
      expect(result.reason).toContain('email webhook URL rejected');
    }
  });

  it('dispatches valid public HTTPS email webhook with AbortSignal timeout', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ messageId: 'em_123' }), { status: 200 })
    );
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { email: 'user@example.com' }) as never,
        projectId: 'test',
        dryRun: false,
        env: { OUTREACH_EMAIL_WEBHOOK_URL: 'https://hooks.example.com/outreach-email' },
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
      makeTrigger('t-email-ok'),
      { shouldDeliver: true, channel: 'email', delayMinutes: 0, reason: 'email preferred' }
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(result).toMatchObject({ status: 'delivered', messageId: 'em_123', channel: 'email' });
  });

  it('defers cleanly when decision.delayMinutes > 0 (quiet hours / fatigue throttle) without sending', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const transport: ChannelTransport = { send: vi.fn() };
    const before = Date.now();
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { phone: '+15551234567' }) as never,
        projectId: 'test',
        dryRun: false,
        transport,
      },
      makeTrigger('t-quiet'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 180, reason: 'quiet hours (10 PM-8 AM)' }
    );

    expect(transport.send).not.toHaveBeenCalled();
    expect(result.status).toBe('processing');
    expect(result.reason).toBe('quiet hours (10 PM-8 AM)');
    expect(updates[0]?.status).toBe('processing');
    expect(updates[0]?.delayMinutes).toBe(180);
    expect(updates[0]?.deferReason).toBe('quiet hours (10 PM-8 AM)');
    expect(updates[0]?.deferredUntil).toBeInstanceOf(Date);
    expect((updates[0]?.deferredUntil as Date).getTime()).toBeGreaterThanOrEqual(
      before + 180 * 60_000 - 1000
    );
  });

  it('fails closed when Firestore user lookup throws (never bypasses safety/opt-out checks)', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const transport: ChannelTransport = { send: vi.fn() };
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, undefined, { getError: new Error('Firestore unavailable') }) as never,
        projectId: 'test',
        dryRun: false,
        transport,
      },
      makeTrigger('t-db-err'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'ok' }
    );

    expect(transport.send).not.toHaveBeenCalled();
    expect(result.status).toBe('failed');
    expect(result.reason).toBe('contact_lookup_failed');
    expect(updates[0]?.status).toBe('failed');
    expect(updates[0]?.error).toBe('contact_lookup_failed');
  });

  it('supports pluggable ChannelTransport for live delivery', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const transport: ChannelTransport = {
      send: vi.fn(async () => ({
        status: 'delivered' as const,
        messageId: 'custom_msg_1',
        reason: 'delivered by custom adapter',
      })),
    };
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { email: 'user@example.com' }) as never,
        projectId: 'test',
        dryRun: false,
        transport,
      },
      makeTrigger('t-custom'),
      { shouldDeliver: true, channel: 'email', delayMinutes: 0, reason: 'email preferred' }
    );

    expect(transport.send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'email',
        recipient: expect.objectContaining({ email: 'user@example.com' }),
      })
    );
    expect(result).toMatchObject({
      status: 'delivered',
      messageId: 'custom_msg_1',
      channel: 'email',
    });
  });

  it('skips live dispatch when user has a safety/opt-out hold', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const transport: ChannelTransport = { send: vi.fn() };
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { phone: '+15551234567', minorHeld: true }) as never,
        projectId: 'test',
        dryRun: false,
        transport,
      },
      makeTrigger('t-held'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'ok' }
    );

    expect(result.status).toBe('skipped');
    expect(result.reason).toContain('minor-care hold');
    expect(transport.send).not.toHaveBeenCalled();
    expect(updates[0]?.status).toBe('skipped');
  });

  it('shouldDeliver false → skipped', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const result = await fulfillDeliveryIntent(
      { db: mockDb(updates) as never, projectId: 'test', dryRun: true },
      makeTrigger('t2'),
      { shouldDeliver: false, channel: 'none', delayMinutes: 0, reason: 'quiet hours' }
    );
    expect(result.status).toBe('skipped');
    expect(updates[0]?.status).toBe('skipped');
  });
});
