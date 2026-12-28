/**
 * Passive capture reuses the contact the caller already saved. Talking about "my dad" again
 * must not save a second father in user_contacts and contact_relationships, whatever the
 * saved one is called. Both stores are in-memory fakes; capture runs for real through
 * processDataCapture, so every row also runs against the code this replaced.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeContact {
  id: string;
  userId: string;
  displayName: string;
  nicknames: string[];
  relationship?: string;
  phones?: Array<{ number: string; type: string; primary?: boolean }>;
  emails: Array<{ address: string; type: string; primary?: boolean }>;
}
interface FakeRow {
  contactId: string;
  name: string;
  phone?: string;
  relationship?: string;
  notes?: string;
}

const h = vi.hoisted(() => ({
  contacts: [] as FakeContact[],
  rows: [] as FakeRow[],
  upserts: [] as FakeRow[],
  readOk: true,
  createThrows: false,
  calls: [] as Array<{ msg?: string; fields: Record<string, unknown> }>,
  background: [] as Array<Promise<unknown>>,
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record = (fields: Record<string, unknown>, msg?: string): void => {
    h.calls.push({ fields, msg });
  };
  const logger = {
    trace: record,
    debug: record,
    info: record,
    warn: record,
    error: record,
    fatal: record,
    child: () => logger,
  };
  return { ...real, getLogger: () => logger, createLogger: () => logger };
});
vi.mock('../../../utils/background-task.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/background-task.js')>()),
  runBackground: (task: Promise<unknown>) => void h.background.push(task),
}));
vi.mock('../../../utils/minor-care.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/minor-care.js')>()),
  memoryHeld: () => false,
  userHeld: () => false,
}));
vi.mock('../../../memory/entity-store/integration.js', () => ({
  isEntityStoreReady: () => false,
  capturePersonEntity: async () => undefined,
}));
vi.mock('../../../services/contacts.js', () => ({
  loadUserContacts: async (userId: string) =>
    h.readOk
      ? { ok: true, contacts: h.contacts.filter((c) => c.userId === userId) }
      : { ok: false, error: 'read failed' },
  // As contacts-management scores it: an exact name, nickname or relationship.
  findContact: async (userId: string, query: string) =>
    h.contacts.find(
      (c) =>
        c.userId === userId &&
        [c.displayName, ...c.nicknames, c.relationship ?? ''].some(
          (v) => v.toLowerCase() === query.toLowerCase()
        )
    ) ?? null,
  createContact: (
    userId: string,
    d: { displayName: string; phone?: string; nicknames?: string[]; relationship?: string }
  ) => {
    if (h.createThrows) throw new Error('write failed');
    const c: FakeContact = {
      id: `c-new-${h.contacts.length + 1}`,
      userId,
      displayName: d.displayName,
      nicknames: d.nicknames ?? [],
      relationship: d.relationship,
      phones: d.phone ? [{ number: d.phone, type: 'mobile', primary: true }] : [],
      emails: [],
    };
    h.contacts.push(c);
    return c;
  },
  updateContact: (id: string, updates: Partial<FakeContact>) =>
    Object.assign(h.contacts.find((c) => c.id === id) ?? {}, updates),
}));
vi.mock('../../../services/contacts/contact-relationship-service.js', () => ({
  loadContacts: async () => ({ ok: true, contacts: h.rows }),
  upsertContact: async (_userId: string, row: FakeRow) => {
    h.upserts.push(row);
    const at = h.rows.findIndex((r) => r.contactId === row.contactId);
    if (at >= 0) h.rows[at] = { ...h.rows[at], ...row };
    else h.rows.push(row);
  },
}));

const { processDataCapture } = await import('../index.js');

const USER = 'uid-capture-01';

async function say(transcript: string): Promise<void> {
  await processDataCapture({ userId: USER, sessionId: 'session-1', transcript });
  await Promise.allSettled(h.background.splice(0));
}

function saved(c: Partial<FakeContact> & { id: string }): FakeContact {
  const contact: FakeContact = { userId: USER, displayName: c.id, nicknames: [], emails: [], ...c };
  h.contacts.push(contact);
  h.rows.push({ contactId: contact.id, name: contact.displayName, relationship: 'family' });
  return contact;
}

beforeEach(() => {
  h.contacts.length = 0;
  h.rows.length = 0;
  h.upserts.length = 0;
  h.calls.length = 0;
  h.readOk = true;
  h.createThrows = false;
});

describe('capture reuses the relative already saved', () => {
  it('"my dad" finds a father saved under his own name: no second contact or row', async () => {
    saved({ id: 'c-father', displayName: 'Tomas Ruiz', relationship: 'father' });
    await say('I miss my dad so much.');
    expect(h.contacts.map((c) => c.id)).toEqual(['c-father']);
    expect(h.rows.map((r) => r.contactId)).toEqual(['c-father']);
  });

  it('a "Pops" nickname is a father: the new number joins him and becomes primary', async () => {
    const pops = saved({
      id: 'c-pops',
      displayName: 'Tomas Ruiz',
      nicknames: ['Pops'],
      phones: [{ number: '+15550100', type: 'home', primary: true }],
    });
    await say("My dad's number is 555-0142.");
    expect(h.contacts).toHaveLength(1);
    expect(pops.phones).toEqual([
      { number: '+15550100', type: 'home', primary: false },
      { number: '+5550142', type: 'mobile', primary: true },
    ]);
    expect(h.upserts).toEqual([{ contactId: 'c-pops', name: 'Tomas Ruiz', phone: '+5550142' }]);
  });

  it('mentioning a saved father with no new number writes nothing and keeps his phone', async () => {
    const dad = saved({
      id: 'c-dad',
      displayName: 'Dad',
      relationship: 'father',
      phones: [{ number: '+15550101', type: 'mobile', primary: true }],
    });
    await say('I love my dad.');
    expect(dad.phones).toEqual([{ number: '+15550101', type: 'mobile', primary: true }]);
    expect(h.contacts).toHaveLength(1);
    expect(h.upserts).toEqual([]);
  });

  it('two saved brothers: nothing written, one counts-only log line', async () => {
    saved({ id: 'c-bro-1', relationship: 'brother' });
    saved({ id: 'c-bro-2', relationship: 'brother' });
    await say("My brother's number is 555-0177.");
    expect(h.contacts.every((c) => (c.phones ?? []).length === 0)).toBe(true);
    expect(h.contacts).toHaveLength(2);
    expect(h.upserts).toEqual([]);
    const skip = h.calls.filter((c) => c.msg === '📇 Capture skipped: ambiguous');
    expect(skip.map((c) => c.fields)).toEqual([{ matches: 2, hasPhone: true }]);
  });

  it('a father only contact_relationships holds (saved by the tool) gains the number', async () => {
    h.rows.push({ contactId: 'c-tool', name: 'Dad', relationship: 'family' });
    await say("My father's number is 555-0150.");
    expect(h.contacts).toEqual([]);
    expect(h.rows).toEqual([
      { contactId: 'c-tool', name: 'Dad', relationship: 'family', phone: '+5550150' },
    ]);
  });

  it('a tool row grouped only as "family" is not a father: "my dad" leaves it alone', async () => {
    h.rows.push({ contactId: 'c-rosa', name: 'Rosa', relationship: 'family' });
    await say("My dad's number is 555-0160.");
    expect(h.rows[0]).toEqual({ contactId: 'c-rosa', name: 'Rosa', relationship: 'family' });
    expect(h.contacts.map((c) => c.displayName)).toEqual(['Dad']);
  });

  it('a store that cannot be read: nothing written (it would look empty)', async () => {
    saved({ id: 'c-father', displayName: 'Tomas Ruiz', relationship: 'father' });
    h.readOk = false;
    await say('I miss my dad so much.');
    expect(h.contacts).toHaveLength(1);
    expect(h.upserts).toEqual([]);
  });
});

describe('a new relative, and captures with no relationship', () => {
  it('nobody saved yet: one contact, then its row', async () => {
    await say("My sister's number is 555-0110.");
    expect(h.contacts.map((c) => [c.displayName, c.nicknames])).toEqual([['Sister', ['sister']]]);
    expect(h.rows).toEqual([
      expect.objectContaining({
        contactId: h.contacts[0]?.id,
        relationship: 'family',
        notes: 'sister',
      }),
    ]);
  });

  it('a create that fails leaves no row pointing at nothing', async () => {
    h.createThrows = true;
    await say("My sister's number is 555-0110.");
    expect(h.rows).toEqual([]);
  });

  it('a number already saved, said with no name: no new contact', async () => {
    saved({ id: 'c-ana', displayName: 'Ana', phones: [{ number: '+5550123', type: 'mobile' }] });
    await say('Save this number 555-0123.');
    expect(h.contacts.map((c) => c.id)).toEqual(['c-ana']);
    expect(h.rows).toHaveLength(1);
  });

  it('a new number said twice with no name: one contact, never one called "Contact"', async () => {
    await say('Save this number 555-0124.');
    await say('Save this number 555-0124.');
    expect(h.contacts.map((c) => c.displayName)).toEqual(['555-0124']);
    expect(h.rows).toHaveLength(1);
  });

  it('no name and no number (an email alone): nothing written', async () => {
    await say('Save jo@example.com please.');
    expect(h.contacts).toEqual([]);
    expect(h.rows).toEqual([]);
  });
});
