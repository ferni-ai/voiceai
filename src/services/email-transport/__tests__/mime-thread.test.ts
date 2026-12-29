/** Answering in the same conversation: In-Reply-To and References, from headers a stranger wrote. */
import { describe, expect, it } from 'vitest';
import { buildMimeMessage } from '../mime.js';

const headersFor = (answers?: { messageId: string; references: string }): string =>
  buildMimeMessage(
    { to: 'sam@mail.example', subject: 'Re: Tomorrow', text: 'hi', kind: 'transactional', answers },
    { address: 'hello@ferni.example' }
  )
    .replace(/\r\n /g, ' ')
    .split('\r\n\r\n')[0];

describe('buildMimeMessage in a thread', () => {
  it('names the answered message and the ones before it', () => {
    const headers = headersFor({ messageId: '<b@x>', references: '<a@x>\r\n\t<b@x>' });
    expect(headers).toContain('\r\nIn-Reply-To: <b@x>\r\nReferences: <a@x> <b@x>\r\n');
  });

  it('adds nothing for a new email or an id that is not one', () => {
    expect(headersFor()).not.toMatch(/In-Reply-To|References/);
    expect(headersFor({ messageId: 'b@x', references: '' })).not.toMatch(/In-Reply-To/);
  });

  it('is marked automatic, so an out-of-office reply does not answer it; a new email is not', () => {
    for (const messageId of ['<b@x>', '']) {
      const headers = headersFor({ messageId, references: '' });
      expect(headers).toContain('\r\nAuto-Submitted: auto-replied\r\n');
      expect(headers).toContain('\r\nX-Auto-Response-Suppress: All\r\n');
    }
    expect(headersFor()).not.toMatch(/Auto-/);
  });

  it("can't be used to add a header", () => {
    const headers = headersFor({
      messageId: '<b@x>\r\nBcc: eve@evil.example',
      references: '<a@x>\r\nBcc: eve@evil.example\r\n<c\r\nBcc:d@x>',
    });
    expect(headers).not.toMatch(/Bcc/);
  });
});
