/** The email that skips the action gate carries one fixed text, and one file may send it. */
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutgoingEmail } from '../../../../types/email-sender.js';
import { setEmailSenderForTests } from '../../../email-transport/index.js';
import { SMS_CRISIS_REPLY } from '../../sms-crisis-screen.js';
import { SMS_AI_REMINDER } from '../../sms-reply/sms-reply-text.js';
import { sendCrisisReplyEmail } from '../crisis-reply-email.js';

const send = vi.fn(async (_email: OutgoingEmail) => ({ ok: true, provider: 'gmail' as const }));

beforeEach(() => setEmailSenderForTests({ provider: 'gmail', isConfigured: () => true, send }));
afterEach(() => {
  setEmailSenderForTests(null);
  send.mockClear();
});

describe('sendCrisisReplyEmail', () => {
  it.each([
    [false, SMS_CRISIS_REPLY],
    [true, `${SMS_CRISIS_REPLY}\n\n${SMS_AI_REMINDER}`],
  ])('sends the fixed words and subject (held: %s)', async (held, text) => {
    expect(await sendCrisisReplyEmail({ to: 'sam@mail.example', held })).toMatchObject({ text });
    expect(send.mock.lastCall?.[0]).toMatchObject({ subject: 'Re: Your email', text });
  });

  it("sends nobody else's words, even when a caller passes them", async () => {
    const extra = {
      text: 'Buy now',
      subject: 'Sale',
      html: '<b>Buy now</b>',
      cc: 'x@mail.example',
    };
    await sendCrisisReplyEmail({ to: 'sam@mail.example', held: false, ...extra });
    expect(JSON.stringify(send.mock.lastCall)).not.toMatch(/Buy now|Sale|x@mail/);
  });

  it('is imported by send-answer.ts alone', () => {
    const found = execFileSync(
      'git',
      ['grep', '-lE', 'crisis-reply-email(\\.js)?[\'"`]', '--', 'src', 'apps', 'scripts'],
      { encoding: 'utf8', maxBuffer: 1 << 28 }
    );
    const importers = found.split('\n').filter((f) => f && !f.includes('__tests__'));
    expect(importers).toEqual(['src/services/outreach/email-reply/send-answer.ts']);
  });
});
