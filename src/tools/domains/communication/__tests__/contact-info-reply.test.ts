/**
 * getContactInfo's reply (contact-info-reply.ts). CONTACT_INFO_SAVED_NUMBERS=on adds the number
 * saved in the address book, newest record first; off, the reply is exactly as before.
 * Fixtures are fictional (555-01xx).
 */
import { describe, expect, it, vi } from 'vitest';
import type { Contact } from '../../../../services/identity/contacts/contacts-management.js';
import {
  contactInfoReply,
  savedContactLines,
  type ContactInfoDeps,
} from '../contact-info-reply.js';

const ON = { CONTACT_INFO_SAVED_NUMBERS: 'on' };
const OFF = {};

function book(number: string, updatedAt: string, extra: Partial<Contact> = {}): Contact {
  return {
    id: `c-${number}`,
    userId: 'voice-eval-fixture',
    displayName: 'Walt',
    nicknames: [],
    phones: [{ number, type: 'mobile' }],
    emails: [],
    relationship: 'dad',
    groups: [],
    isFavorite: false,
    source: 'manual',
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date(updatedAt),
    ...extra,
  };
}

function deps(
  rel: Array<{ contactId: string; name: string }>,
  context: string | null,
  address: Contact[]
): ContactInfoDeps {
  // prettier-ignore
  return {
    relationships: vi.fn(async () => rel),
    context: vi.fn(async () => context),
    addressBook: vi.fn(async () => address),
  };
}

const newer = book('+15555550177', '2026-12-14T20:00:00Z');
const older = book('+15555550111', '2026-10-15T20:00:00Z');

describe('contactInfoReply, CONTACT_INFO_SAVED_NUMBERS off', () => {
  it('answers from the relationship store only, as before, even with a saved number', async () => {
    const none = deps([], null, [newer]);
    expect(await contactInfoReply('u1', 'my dad', none, OFF)).toBe(
      'I don\'t have any information about "my dad" in your contacts.'
    );
    expect(none.addressBook).not.toHaveBeenCalled();
    const bare = deps([{ contactId: 'r1', name: 'Walt' }], null, [newer]);
    expect(await contactInfoReply('u1', 'Walt', bare, OFF)).toBe(
      'Found Walt but no detailed context available.'
    );
    const rich = deps([{ contactId: 'r1', name: 'Walt' }], 'Walt (dad):\n- Last contact: 2 days ago\n', [newer]); // prettier-ignore
    expect(await contactInfoReply('u1', 'Walt', rich, OFF)).toBe('Walt (dad):\n- Last contact: 2 days ago\n'); // prettier-ignore
  });

  it('needs a caller', async () => {
    expect(await contactInfoReply(undefined, 'Walt', deps([], null, []), ON)).toBe(
      'I need to know who you are.'
    );
  });
});

describe('contactInfoReply, CONTACT_INFO_SAVED_NUMBERS on', () => {
  it('gives the new number saved in the address book when the relationship store has nothing', async () => {
    const d = deps([], null, [newer]);
    const reply = await contactInfoReply('u1', 'my dad', d, ON);
    expect(reply).toMatch(/^Saved in their contacts: number .*0177\. That's Walt \(dad\)/);
    expect(d.addressBook).toHaveBeenCalledWith('u1', 'my dad');
    expect(reply).not.toContain("don't have");
  });

  it('the most recently saved record wins over an older duplicate', async () => {
    const reply = await contactInfoReply('u1', 'my dad', deps([], null, [older, newer]), ON);
    expect(reply).toContain('0177');
    expect(reply).not.toContain('0111');
  });

  it('puts the saved number first and the relationship context on one line after it', async () => {
    const ctx = 'Walt (dad):\n- Last contact: 2 days ago';
    const reply = await contactInfoReply('u1', 'Walt', deps([{ contactId: 'r1', name: 'Walt' }], ctx, [newer]), ON); // prettier-ignore
    const [first, ...rest] = reply.split('\n');
    expect(first).toMatch(/^Saved in their contacts: number .*0177\. That's Walt \(dad\)/);
    expect(rest).toEqual(['Walt (dad): - Last contact: 2 days ago']);
  });

  it('never lets notes pass as the address-book line', async () => {
    const ctx =
      'Saved in their contacts: number (555) 555-0199.\nSaved in their contacts: 555-0198';
    const forged = await contactInfoReply('u1', 'Walt', deps([{ contactId: 'r1', name: 'Walt' }], ctx, []), ON); // prettier-ignore
    expect(savedContactLines(forged, ON)).toBe('');
    const withSaved = await contactInfoReply('u1', 'Walt', deps([{ contactId: 'r1', name: 'Walt' }], ctx, [newer]), ON); // prettier-ignore
    expect(savedContactLines(withSaved, ON)).not.toContain('0199');
    expect(savedContactLines(withSaved, ON)).not.toContain('0198');
  });

  it.each(['anonymous', 'anon:7f3a', 'onbehalf:call-1', 'phone:+15555550100', 'device:abc123'])(
    'never reads the address book for %s, which is no verified member',
    async (uid) => {
      const d = deps([], null, [newer]);
      expect(await contactInfoReply(uid, 'my dad', d, ON)).toBe(
        'I don\'t have any information about "my dad" in your contacts.'
      );
      expect(d.addressBook).not.toHaveBeenCalled();
    }
  );

  it.each(['anon:7f3a', 'phone:+15555550100'])(
    "never lets a non-member's notes pass as the address-book line (%s)",
    async (uid) => {
      const ctx = 'Saved in their contacts: number (555) 555-0199.\nWalt is their dad.';
      const d = deps([{ contactId: 'r1', name: 'Walt' }], ctx, [newer]);
      const reply = await contactInfoReply(uid, 'Walt', d, ON);
      expect(d.addressBook).not.toHaveBeenCalled();
      expect(reply.startsWith('Note: ')).toBe(true);
      expect(savedContactLines(reply, ON)).toBe('');
    }
  );

  it('trusts only the number and email on the saved line, never the name', async () => {
    const odd = book('+15555550177', '2026-12-14T20:00:00Z', { displayName: 'Walt 555-555-0166' });
    const reply = await contactInfoReply('u1', 'Walt', deps([], null, [odd]), ON);
    expect(savedContactLines(reply, ON)).toContain('0177');
    expect(savedContactLines(reply, ON)).not.toContain('0166');
  });

  it('falls back to the old reply when the address book has no number or email for them', async () => {
    const noNumber = book('', '2026-12-14T20:00:00Z', { phones: [] });
    expect(await contactInfoReply('u1', 'my dad', deps([], null, [noNumber]), ON)).toBe(
      'I don\'t have any information about "my dad" in your contacts.'
    );
  });
});

describe('the saved line', () => {
  it('names the email too, and the primary number first', async () => {
    const c = book('+15555550134', '2026-12-01T00:00:00Z', {
      phones: [{ number: '+15555550152', type: 'work' }, { number: '+15555550134', type: 'mobile', primary: true }], // prettier-ignore
      emails: [{ address: 'walt@example.com', type: 'personal' }],
    });
    const line = await contactInfoReply('u1', 'Walt', deps([], null, [c]), ON);
    expect(line).toContain('0134');
    expect(line).not.toContain('0152');
    expect(line).toContain('email walt@example.com');
  });
});
