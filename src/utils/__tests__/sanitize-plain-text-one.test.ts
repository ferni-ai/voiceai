/**
 * One sanitizePlainText (#4900). The tools and communication-service had a copy each,
 * differing in three ways: the comms copy dropped `<` and `>`, cut at 10,000 not 1,000,
 * and cut after cleaning rather than before. One function now takes those as options;
 * the defaults are the tools', and communication-service passes its own. Every expected
 * value here is what main's copy returned for the same input.
 */
import { describe, expect, it, vi } from 'vitest';
import type { EmailSender, OutgoingEmail } from '../../types/email-sender.js';

const sent: OutgoingEmail[] = [];
vi.mock('../../services/email-transport/index.js', () => ({
  getEmailSender: (): EmailSender => ({
    provider: 'gmail',
    isConfigured: () => true,
    send: async (email) => {
      sent.push(email);
      return { ok: true, provider: 'gmail', messageId: 'm1' };
    },
  }),
}));

const { sendEmail } = await import('../../services/communication-service.js');
const tools = await import('../../tools/validation.js');
const { sanitizePlainText } = await import('../validation.js');

/** Over the cap, with characters to clean before it: where the two orders differ. */
const LONG = 'a'.repeat(9998) + '<\x00>' + 'bcd';

describe('one sanitizePlainText', () => {
  it('the tools path is the utils function', () => {
    expect(tools.sanitizePlainText).toBe(sanitizePlainText);
  });

  it.each([
    ['tags and a bell', '  Hi <b>Sam</b>\x07!  ', 'Hi bSam/b!'],
    ['newline and tab kept', 'line1\nline2\tx\x0B', 'line1\nline2\tx'],
    ['cut after cleaning', LONG, 'a'.repeat(9998) + 'bc'],
    ['cleaned after trimming', '\x00\x00  x', '  x'],
  ])('an email body and subject come out as on main: %s', async (_name, input, expected) => {
    sent.length = 0;
    await sendEmail('sam@example.com', input, input);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toBe(expected);
    expect(sent[0]?.subject).toBe(expected);
  });

  it.each([
    ['tags kept, bell removed', '  Hi <b>Sam</b>\x07!  ', undefined, 'Hi <b>Sam</b>!'],
    ['cut before cleaning', 'a'.repeat(999) + '\x00bc', undefined, 'a'.repeat(999)],
    ['a number is the cap', '<abc>de', 5, '<abc>'],
    ['cleaned after trimming', '\x00\x00  x', undefined, '  x'],
  ])('tool defaults are as on main: %s', (_name, input, cap, expected) => {
    expect(
      cap === undefined ? tools.sanitizePlainText(input) : tools.sanitizePlainText(input, cap)
    ).toBe(expected);
  });

  it('empty and non-string input gives an empty string', () => {
    expect(sanitizePlainText('')).toBe('');
    expect(sanitizePlainText(null as unknown as string)).toBe('');
  });
});
