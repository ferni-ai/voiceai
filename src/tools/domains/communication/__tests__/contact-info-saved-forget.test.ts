/**
 * getContactInfo's saved number goes through the shared address-book reader (findRemembered), so
 * a number the caller asked Ferni to forget is never read back. Only the contact store and the
 * stored forget topics are stubbed; the reader and the forget match are real. Fictional data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const book = vi.hoisted(() => ({
  theo: {
    id: 'c-theo',
    displayName: 'Theo',
    nicknames: [],
    relationship: 'brother',
    phones: [{ number: '+14355550142', type: 'mobile', primary: true }],
    emails: [{ address: 'theo.example@example.com', type: 'personal' }],
    groups: [],
    isFavorite: false,
    updatedAt: new Date('2026-12-10T00:00:00Z'),
  },
  topics: [] as string[],
  asked: [] as string[],
}));

vi.mock('../../../../services/contacts.js', async (orig) => ({
  ...(await orig<object>()),
  searchContacts: vi.fn(async (uid: string, q: string) => {
    book.asked.push(uid);
    return q.toLowerCase().includes('theo') ? [{ contact: book.theo, score: 1 }] : [];
  }),
}));
vi.mock('../../../../memory/recall/forget-topics-source.js', async (orig) => ({
  ...(await orig<object>()),
  topicsWithin: vi.fn(async () => book.topics),
}));

import { findRemembered } from '../../../scheduling/remembered-contacts.js';
import { contactInfoReply } from '../contact-info-reply.js';

const ON = { CONTACT_INFO_SAVED_NUMBERS: 'on' };
const USER = 'member-saved-forget';
const deps = {
  relationships: async () => [],
  context: async () => null,
  addressBook: findRemembered,
};

beforeEach(() => vi.stubEnv('FORGET_EVERY_READER', 'on'));
afterEach(() => {
  vi.unstubAllEnvs();
  book.topics = [];
  book.asked = [];
});

describe('getContactInfo reads the saved number through the shared reader', () => {
  it("gives Theo's saved number, from the session caller's own address book", async () => {
    const reply = await contactInfoReply(USER, 'Theo', deps, ON);
    expect(reply).toMatch(/0142/);
    expect(book.asked).toEqual([USER]);
  });

  it('"forget Theo\'s number": the number is left out', async () => {
    book.topics = ["Theo's phone number"];
    const reply = await contactInfoReply(USER, 'Theo', deps, ON);
    expect(reply).not.toMatch(/0142/);
    expect(reply).toContain('theo.example@example.com');
  });
});
