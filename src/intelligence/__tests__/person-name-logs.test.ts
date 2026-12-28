/**
 * The people a user talks about, and the user's own name, stay out of the logs (#4978 part i).
 * Data capture, the relational network, nicknames and story continuity run for real with a
 * fictional name, and every log call is recorded. Storage is stubbed. Each failing store write
 * logs its error line with the error's class only: never its message, which can quote the name.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  calls: [] as Array<{ level: string; fields: Record<string, unknown>; msg?: string }>,
  background: [] as Array<Promise<unknown>>,
  findContact: vi.fn(async (): Promise<{ id: string } | null> => null),
  saved: [] as Array<Record<string, unknown>>,
  capture: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
  upsert: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
}));

vi.mock('../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: Record<string, unknown>, msg?: string): void => {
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
  return { ...real, getLogger: () => logger, createLogger: () => logger };
});
vi.mock('../../utils/background-task.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/background-task.js')>()),
  runBackground: (task: Promise<unknown>) => {
    h.background.push(task);
  },
}));
vi.mock('../../utils/minor-care.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/minor-care.js')>()),
  memoryHeld: () => false,
  userHeld: () => false,
}));
vi.mock('../../memory/entity-store/integration.js', () => ({
  isEntityStoreReady: () => true,
  capturePersonEntity: (...args: unknown[]) => h.capture(...args),
}));
vi.mock('../../services/contacts.js', () => ({
  findContact: h.findContact,
  loadUserContacts: async () => ({ ok: true, contacts: h.saved }),
  createContact: () => ({ id: 'contact-new-1' }),
  updateContact: () => undefined,
}));
vi.mock('../../services/contacts/contact-relationship-service.js', () => ({
  loadContacts: async () => ({ ok: true, contacts: [] }),
  upsertContact: (...args: unknown[]) => h.upsert(...args),
}));

const { processDataCapture } = await import('../data-capture/index.js');
const relational = await import('../deep-understanding/relationships.js');
const nicknames = await import('../../conversation/superhuman/nicknames.js');
const story = await import('../../conversation/superhuman/story-continuity.js');

const USER = 'riley-test-01';
const NAME = 'Odalys Fenwick';

function msgs(): Array<string | undefined> {
  return h.calls.map((c) => c.msg);
}

/** No log line holds the name, the nickname, or the free text said about the person. */
function expectNothingSaid(): void {
  for (const c of h.calls)
    expect(JSON.stringify(c).toLowerCase()).not.toMatch(/odalys|fenwick|odie|bakery|interview/);
}

beforeEach(() => {
  h.calls.length = 0;
  h.background.length = 0;
  h.findContact.mockClear();
  h.saved.length = 0;
  h.capture.mockReset().mockResolvedValue(undefined);
  h.upsert.mockReset().mockResolvedValue(undefined);
});

/** The error line's fields; undefined when it never fired, which fails the toEqual. */
function fieldsOf(msg: string): unknown {
  return h.calls.find((c) => c.msg === msg)?.fields;
}

/** Capture a contact by name and number, every background write awaited. */
async function captureContact(): Promise<void> {
  await processDataCapture({
    userId: USER,
    sessionId: 'session-1',
    transcript: "Save my sister Odalys Fenwick's number, it's 801-555-0142",
  });
  await Promise.all(h.background);
}

describe('people the user talks about stay out of the logs', () => {
  // Capture names the person by the relationship word ("Sister"), so these logs never held a
  // person's name; they now log the contact id in its place, with no `name` key at all.
  it('data capture: a new contact, then the same contact updated', async () => {
    await processDataCapture({
      userId: USER,
      sessionId: 'session-1',
      transcript: "Save my sister's number, it's 801-555-0142",
    });
    await Promise.all(h.background);
    for (const m of [
      '🧠 Captured to unified entity store',
      '📇 Created contact via data capture',
      '📇 Also synced to contact_relationships for telephony',
    ])
      expect(msgs()).toContain(m);
    expect(
      h.calls.find((c) => c.msg === '📇 Created contact via data capture')?.fields
    ).toMatchObject({ contactId: 'contact-new-1', relationship: 'sister' });

    h.findContact.mockResolvedValueOnce({ id: 'contact-old-7' });
    h.saved.push({ id: 'contact-old-7', relationship: 'sister', nicknames: [], emails: [] });
    h.background.length = 0;
    await processDataCapture({
      userId: USER,
      sessionId: 'session-1',
      transcript: "Save my sister's new number, it's 801-555-0199",
    });
    await Promise.all(h.background);
    expect(
      h.calls.find((c) => c.msg === '📇 Updated existing contact via data capture')?.fields
    ).toMatchObject({ contactId: 'contact-old-7' });

    for (const c of h.calls) expect(c.fields).not.toHaveProperty('name');
  });

  it('the relational network: a person mentioned, then a tension with them', () => {
    const person = relational.recordPersonMention(USER, {
      name: NAME,
      type: 'friend',
      role: 'friend',
      contextSnippet: 'we met at the bakery',
      emotionalTone: 'neutral',
      emotionIntensity: 0.3,
      topics: ['money'],
      wasPositive: false,
      wasStressed: false,
    });
    expect(
      relational.detectUnspokenTension(USER, "I've been avoiding it", person, ['money'])
    ).not.toBeNull();
    expect(msgs()).toEqual(
      expect.arrayContaining(['👤 Person mention recorded', '🔒 Unspoken tension detected'])
    );
    expectNothingSaid();
  });

  it("nicknames: the user's own name and a nickname", () => {
    nicknames.setUserName(USER, 'Odalys');
    nicknames.addNickname(USER, 'Odie');
    expect(msgs()).toEqual(expect.arrayContaining(['👤 User name set', '🏷️ Nickname added']));
    expectNothingSaid();
  });

  it('story continuity: a new person, a detail about them and their storyline', () => {
    const person = story.getOrCreatePerson(USER, { name: NAME, relationship: 'friend' });
    story.addPersonDetail(USER, person.id, { type: 'job', detail: 'Odalys opened a bakery' });
    story.updateStoryline(USER, person.id, 'Odalys and the bakery lease', 'interview went well');
    expect(msgs()).toEqual(
      expect.arrayContaining([
        "👥 New person in user's life tracked",
        'Added detail about person',
        'Storyline updated',
      ])
    );
    expectNothingSaid();
  });
});

describe('a failing store write logs its error, never the name', () => {
  it('data capture: the entity store write fails', async () => {
    // The store's error quotes the person it choked on; the log keeps only the error's class.
    h.capture.mockRejectedValueOnce(new TypeError('no entity for Odalys Fenwick'));
    await captureContact();
    // The transcript, name and all, reached the store write that failed
    expect(JSON.stringify(h.capture.mock.calls)).toMatch(/odalys/i);
    expect(fieldsOf('Entity store capture failed (non-fatal, continuing to legacy)')).toEqual({
      error: 'TypeError',
      status: undefined,
    });
    expectNothingSaid();
  });

  it('data capture: the telephony contact sync fails', async () => {
    h.upsert.mockRejectedValueOnce(new RangeError('duplicate contact Odalys Fenwick'));
    await captureContact();
    expect(h.upsert).toHaveBeenCalled();
    expect(fieldsOf('Failed to sync contact to relationships (non-fatal)')).toEqual({
      error: 'RangeError',
      status: undefined,
    });
    expectNothingSaid();
  });
});
