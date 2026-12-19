/**
 * The concierge SMS sender logs ids and lengths, never a phone number or the text of a message
 * (#5104). Each path runs for real with a fictional number and message text, and every logged
 * object is checked for both.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SendSmsOptions } from '../sms-sender.js';

const h = vi.hoisted(() => ({
  calls: [] as Array<{ level: string; fields: unknown; msg: unknown }>,
  to: '+18015550123',
  from: '+18015550188',
  reply: 'Yes we can come Tuesday after four, the quote is cobalt lantern',
}));

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../utils/safe-logger.js')>();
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
  return { ...real, createLogger: () => logger };
});
// The owner's text grant has its own tests; here the text may go out.
vi.mock('../../../../utils/consent-port.js', () => ({ ownerRefusal: async () => null }));

const target = {
  id: 'target-1',
  requestId: 'req-1',
  name: 'Harbor Plumbing',
  phone: h.to,
  attempts: 0,
};

function logged(): string {
  return JSON.stringify(h.calls);
}

function expectNoNumberOrText(): void {
  const text = logged();
  expect(text).not.toContain('8015550123');
  expect(text).not.toContain('8015550188');
  expect(text).not.toContain('cobalt lantern');
}

async function load(): Promise<typeof import('../sms-sender.js')> {
  vi.resetModules();
  return import('../sms-sender.js');
}

const sendOptions: SendSmsOptions = {
  target: target as never,
  domain: 'local_service',
  type: 'quote',
  requirements: {},
  customMessage: 'Can you send a quote for a leaking tap?',
};

describe('concierge SMS sender logs', () => {
  beforeEach(() => {
    h.calls.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('logs no number when Twilio is not set up and the text is simulated', async () => {
    vi.stubEnv('TWILIO_ACCOUNT_SID', '');
    const { SmsSender } = await load();
    const sender = new SmsSender({ userId: 'riley-test-01', userName: 'Riley' });

    const result = await sender.send(sendOptions);

    expect(result.success).toBe(true);
    expect(h.calls.map((c) => c.msg)).toEqual(
      expect.arrayContaining(['Sending SMS', 'Simulated SMS sent'])
    );
    expectNoNumberOrText();
  });

  it('logs no number when the text goes through Twilio', async () => {
    vi.stubEnv('TWILIO_ACCOUNT_SID', 'AC_test');
    vi.stubEnv('TWILIO_AUTH_TOKEN', 'token_test');
    vi.stubEnv('TWILIO_CONCIERGE_NUMBER', '+18015550100');
    const { SmsSender } = await load();
    const sender = new SmsSender({ userId: 'riley-test-01', userName: 'Riley' });

    const result = await sender.send(sendOptions);

    expect(result.success).toBe(true);
    expect(h.calls.map((c) => c.msg)).toContain('Would send SMS via Twilio');
    expectNoNumberOrText();
  });

  it("logs neither the sender's number nor the text of a reply", async () => {
    const { SmsSender } = await load();
    const sender = new SmsSender({ userId: 'riley-test-01', userName: 'Riley' });

    await sender.handleIncomingResponse(h.from, h.reply, 'req-1');

    expect(h.calls.map((c) => c.msg)).toContain('Received SMS response');
    expect(logged()).toContain('req-1');
    expectNoNumberOrText();
  });
});
