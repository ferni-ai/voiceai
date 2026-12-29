/**
 * Reading a reply: who it is really from, whether a person wrote it, and what
 * they wrote. Fictional people and domains only.
 */
import { describe, expect, it } from 'vitest';
import type { MailMessage, MailPart } from '../gmail-message.js';
import { readReply } from '../read-reply.js';

const TOKEN = 'a'.repeat(32);
const ADDRESS = `replies+r_${TOKEN}@ferni.example`;
const PASS =
  'mx.google.com; dkim=pass header.i=@mail.example header.s=s1 header.b=Ab12; spf=pass (google.com: domain of sam@mail.example designates 192.0.2.1 as permitted sender) smtp.mailfrom=sam@mail.example; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=mail.example';

const encoded = (text: string | Buffer) => ({ data: Buffer.from(text).toString('base64url') });
const plain = (text: string): MailPart => ({ mimeType: 'text/plain', body: encoded(text) });

type Headers = Record<string, string | string[] | undefined>;
function mail(body: MailPart | string, headers: Headers = {}): MailMessage {
  const all: Headers = {
    'Delivered-To': ADDRESS,
    'Authentication-Results': PASS,
    From: 'Sam Rivera <sam@mail.example>',
    To: `Ferni <${ADDRESS}>`,
    Subject: 'Re: Tomorrow',
    'Message-ID': '<m2@mail.example>',
    References: '<m1@ferni.example>',
    ...headers,
  };
  const part = typeof body === 'string' ? plain(body) : body;
  return {
    id: 'g1',
    threadId: 't1',
    payload: {
      ...part,
      headers: [
        ...Object.entries(all).flatMap(([name, value]) =>
          [value ?? []].flat().map((v) => ({ name, value: v }))
        ),
        ...(part.headers ?? []),
      ],
    },
  };
}
const textOf = (body: MailPart | string): unknown => {
  const reply = readReply(mail(body));
  return 'text' in reply ? reply.text : reply;
};

describe('a real reply', () => {
  it('gives the token, the proven sender, the words and what answering in-thread needs', () => {
    expect(readReply(mail('It went well!'))).toEqual({
      token: TOKEN,
      from: 'sam@mail.example',
      text: 'It went well!',
      subject: 'Re: Tomorrow',
      messageId: '<m2@mail.example>',
      references: '<m1@ferni.example>',
    });
  });

  it('finds the token when only To carries it, in any case', () => {
    const headers = { 'Delivered-To': 'replies@ferni.example', To: ADDRESS.toUpperCase() };
    expect(readReply(mail('hi', headers))).toMatchObject({ token: TOKEN });
  });

  it('takes a domain without DMARC on its own DKIM signature', () => {
    const headers = {
      'Authentication-Results': 'mx.google.com; dkim=pass header.i=@mail.example header.s=s1',
    };
    expect(readReply(mail('hi', headers))).toMatchObject({ from: 'sam@mail.example' });
  });
});

describe('a sender nobody proved', () => {
  const other = PASS.replaceAll('mail.example', 'evil.example');
  it.each<[string, Headers]>([
    ['no result at all', { 'Authentication-Results': undefined }],
    ['DMARC failed', { 'Authentication-Results': PASS.replace('dmarc=pass', 'dmarc=fail') }],
    ['DMARC passed for another domain', { 'Authentication-Results': other }],
    [
      'DKIM of another domain, no DMARC',
      { 'Authentication-Results': 'mx.google.com; dkim=pass header.i=@evil.example' },
    ],
    [
      'a lookalike domain signed it',
      { 'Authentication-Results': 'mx.google.com; dkim=pass header.i=@mail.example.evil.example' },
    ],
    [
      'the pass is in a header the sender added below the real one',
      { 'Authentication-Results': ['mx.google.com; dmarc=fail header.from=mail.example', PASS] },
    ],
    [
      'another server wrote the result',
      { 'Authentication-Results': PASS.replace('mx.google.com', 'mx.evil.example') },
    ],
    [
      'the pass is inside words the sender chose',
      {
        'Authentication-Results':
          'mx.google.com; spf=pass (domain of "x; dmarc=pass header.from=mail.example ;"@evil.example) smtp.mailfrom="x; dmarc=pass header.from=mail.example ;"@evil.example',
      },
    ],
    ['two From lines', { From: ['sam@mail.example', 'eve@mail.example'] }],
    ['two addresses in From', { From: 'sam@mail.example, eve@evil.example' }],
  ])('%s', (_why, headers) => {
    expect(readReply(mail('hi', headers))).toEqual({ skipped: 'sender_not_proven' });
  });

  it('reads the address, not a name that looks like one', () => {
    const headers = {
      From: '"sam@mail.example" <eve@evil.example>',
      'Authentication-Results': other,
    };
    expect(readReply(mail('hi', headers))).toMatchObject({ from: 'eve@evil.example' });
  });
});

describe('not a reply from a person', () => {
  it.each<[string, Headers]>([
    ['out of office', { 'Auto-Submitted': 'auto-replied' }],
    ['bulk', { Precedence: 'bulk' }],
    ['autoreply', { 'X-Autoreply': 'yes' }],
    ['a list', { 'List-Id': '<news.mail.example>' }],
    ['a bounce', { 'Return-Path': '<>' }],
    ['the mail system', { From: 'Mail Delivery <mailer-daemon@mail.example>' }],
  ])('%s', (_why, headers) => {
    expect(readReply(mail('hi', headers))).toEqual({ skipped: 'automatic' });
  });

  it('reads one marked "Auto-Submitted: no"', () => {
    expect(readReply(mail('hi', { 'Auto-Submitted': 'no' }))).toMatchObject({ text: 'hi' });
  });

  it('skips mail with no token, or with two different ones', () => {
    const none = { 'Delivered-To': 'replies@ferni.example', To: 'replies@ferni.example' };
    expect(readReply(mail('hi', none))).toEqual({ skipped: 'no_token' });
    const second = { Cc: `replies+r_${'f'.repeat(32)}@ferni.example` };
    expect(readReply(mail('hi', second))).toEqual({ skipped: 'no_token' });
  });

  it('skips a reply that only quotes', () => {
    expect(readReply(mail('> How did it go?'))).toEqual({ skipped: 'no_words' });
  });
});

describe('what they wrote', () => {
  it('drops the quoted email and its "wrote:" line, also when that wraps', () => {
    expect(
      textOf(
        'It went well!\r\n\r\nOn Mon, Dec 28, 2026 at 9:00 AM Ferni from Ferni <\r\nhello@ferni.example> wrote:\r\n\r\n> How did it go?\r\n> Ferni\r\n'
      )
    ).toBe('It went well!');
  });

  it('keeps words written between and below the quotes', () => {
    const body =
      'Hi\n\nOn Mon, Dec 28, 2026 Ferni wrote:\n> How are you?\nNot good.\n> Sleep?\nNo.';
    expect(textOf(body)).toBe('Hi\n\nNot good.\n\nNo.');
  });

  it('keeps their own sentence that starts with "On" and ends with "wrote:"', () => {
    const body = 'On Sunday I found the letter she wrote:\nI cried.';
    expect(textOf(body)).toBe(body);
  });

  it('drops an Outlook quote and a phone signature', () => {
    const quote = 'From: Ferni <hello@ferni.example>\nSent: Monday, December 28, 2026 9:00 AM\nHi';
    expect(textOf(`Yes please.\nSent from my iPhone\n\n${quote}`)).toBe('Yes please.');
    expect(textOf(`Yes.\n\n-----Original Message-----\nHi`)).toBe('Yes.');
  });

  it('prefers plain text over HTML and never reads an attachment', () => {
    const attached = { ...plain('a private file'), filename: 'notes.txt' };
    const html = { mimeType: 'text/html', body: encoded('<p>html</p>') };
    const parts = [attached, { mimeType: 'multipart/alternative', parts: [plain('hi'), html] }];
    expect(textOf({ mimeType: 'multipart/mixed', parts })).toBe('hi');
  });

  it('reads an HTML-only reply without its quote or markup', () => {
    const html =
      '<head><style>p{}</style></head><div>Tom &amp; I<br>are &lt;ok&gt;</div><blockquote>old<blockquote>older</blockquote></blockquote><p>Bye</p><blockquote>x</blockquote>';
    expect(textOf({ mimeType: 'text/html', body: encoded(html) })).toBe('Tom & I\nare <ok>\nBye');
  });

  it('reads the charset it was sent in', () => {
    const part: MailPart = {
      mimeType: 'multipart/alternative',
      parts: [
        {
          mimeType: 'text/plain',
          headers: [{ name: 'Content-Type', value: 'text/plain; charset="ISO-8859-1"' }],
          body: encoded(Buffer.from('café', 'latin1')),
        },
      ],
    };
    expect(textOf(part)).toBe('café');
  });

  it('caps a very long one', () => {
    expect(textOf('a'.repeat(50_000))).toHaveLength(10_000);
  });
});
