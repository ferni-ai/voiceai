import { describe, it, expect, vi } from 'vitest';
import { fulfillDeliveryIntent } from '../delivery-adapter.js';
import type { ChannelTransport, OutreachTrigger } from '../../types.js';

function mockDb(
  updates: Array<Record<string, unknown>>,
  userData?: Record<string, unknown>
) {
  return {
    collection: (name: string) => ({
      doc: () => ({
        update: async (data: Record<string, unknown>) => {
          updates.push(data);
        },
        ...(name === 'bogle_users' && userData
          ? {
              get: async () => ({
                exists: true,
                data: () => userData,
              }),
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

  it('live SMS dispatches via Twilio REST API and marks delivered with messageId', async () => {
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
          TWILIO_ACCOUNT_SID: 'AC123',
          TWILIO_AUTH_TOKEN: 'tok',
          TWILIO_PHONE_NUMBER: '+15550009999',
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
      makeTrigger('t-sms'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'preferred' }
    );

    expect(fetchMock).toHaveBeenCalledOnce();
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

  it('live SMS provider failure marks trigger failed honestly', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async () => new Response('invalid recipient', { status: 400 }));
    const result = await fulfillDeliveryIntent(
      {
        db: mockDb(updates, { phone: '+15551234567' }) as never,
        projectId: 'test',
        dryRun: false,
        env: {
          TWILIO_ACCOUNT_SID: 'AC123',
          TWILIO_AUTH_TOKEN: 'tok',
          TWILIO_PHONE_NUMBER: '+15550009999',
        },
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
      makeTrigger('t-sms-fail'),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'preferred' }
    );

    expect(result.status).toBe('failed');
    expect(result.reason).toContain('HTTP 400');
    expect(updates[0]?.status).toBe('failed');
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
