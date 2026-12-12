/**
 * Twilio call and SMS tracking logs the Twilio ids and status, never a phone number or Twilio's
 * error text, which can quote the number (#5104). Each path runs for real with fictional numbers.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  calls: [] as Array<{ level: string; fields: unknown; msg: unknown }>,
  to: '+18015550123',
  from: '+18015550188',
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown, msg?: unknown): void => {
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
  return { ...real, getLogger: () => logger };
});
vi.mock('../../../memory/redis-cache.js', () => ({ getRedisCache: () => null }));
vi.mock('../../scheduling/appointment-followup.js', () => ({
  getAppointmentFollowUpService: () => ({ recordCallAttempt: vi.fn() }),
}));

import { getTwilioWebhookService } from '../twilio-webhooks.js';

function expectNoNumber(): void {
  const text = JSON.stringify(h.calls);
  expect(text).not.toContain('8015550123');
  expect(text).not.toContain('8015550188');
}

describe('Twilio webhook logs', () => {
  beforeEach(() => {
    h.calls.length = 0;
  });

  it('logs the call id, not the number, when a call starts being tracked', () => {
    getTwilioWebhookService().trackCall('CA_1', h.to, h.from, 'appt-1');

    expect(h.calls).toEqual([
      expect.objectContaining({ fields: expect.objectContaining({ callSid: 'CA_1' }) }),
    ]);
    expectNoNumber();
  });

  it("logs the message id and error code, not the numbers or Twilio's error text, when a text fails", () => {
    getTwilioWebhookService().handleSMSStatus({
      MessageSid: 'SM_1',
      AccountSid: 'AC_1',
      From: h.from,
      To: h.to,
      MessageStatus: 'undelivered',
      ErrorCode: '30003',
      ErrorMessage: `Unreachable destination handset ${h.to}`,
    });

    const failed = h.calls.find((c) => c.level === 'error');
    expect(failed?.fields).toEqual(
      expect.objectContaining({
        MessageSid: 'SM_1',
        MessageStatus: 'undelivered',
        ErrorCode: '30003',
      })
    );
    expect(JSON.stringify(h.calls)).not.toContain('Unreachable destination');
    expectNoNumber();
  });
});
