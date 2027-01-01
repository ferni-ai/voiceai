/**
 * Communication archaeology logs a stand-in for a contact's name (whether one was given and its
 * length), never the name itself (#4978). Each function runs for real against an in-memory
 * Firestore with a fictional name; a second store that fails drives the warning paths, which
 * log no name at all.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ level: string; fields: unknown }> = [];
  const docs = new Map<string, unknown>();
  // A chainable stand-in for the Firestore calls this module makes.
  const node = (path: string): Record<string, unknown> => ({
    collection: (c: string) => node(`${path}/${c}`),
    doc: (id: string) => node(`${path}/${id}`),
    where: () => node(path),
    orderBy: () => node(path),
    limit: () => node(path),
    set: async (data: unknown) => void docs.set(path, data),
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path), docs: [] }),
  });
  const failing = {
    collection: () => {
      throw new Error('firestore unavailable');
    },
  };
  return { calls, docs, db: node('') as unknown, failing, useFailing: false };
});

vi.mock('../../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown): void => {
      h.calls.push({ level, fields });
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
vi.mock('../../../../../services/superhuman/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => (h.useFailing ? h.failing : h.db),
}));

const archaeology = await import('../communication-archaeology.js');

const NAME = 'Quillon Marsh';
const USER = 'riley-test-01';

beforeEach(() => {
  h.calls.length = 0;
  h.docs.clear();
  h.useFailing = false;
});

function expectNoName(): void {
  expect(h.calls.length).toBeGreaterThan(0);
  for (const c of h.calls) expect(JSON.stringify(c.fields)).not.toContain(NAME);
}

describe('communication archaeology: no person name in its logs (#4978)', () => {
  it.each([
    [
      'recordCommunicationEvent',
      () =>
        archaeology.recordCommunicationEvent(USER, {
          userId: USER,
          contactName: NAME,
          type: 'had',
          summary: 'talked about the move',
          topics: ['move'],
          sentiment: 0.2,
          emotionalWeight: 0.4,
          occurredAt: Date.now(),
        }),
    ],
    ['updateContactProfile', () => archaeology.updateContactProfile(USER, NAME, {})],
  ])('%s logs hadName and nameLength, never the name', async (_fn, run) => {
    await run();
    expectNoName();
    expect(h.calls.map((c) => c.fields)).toContainEqual(
      expect.objectContaining({ hadName: true, nameLength: NAME.length })
    );
  });

  it.each([
    ['getConversationHistory', () => archaeology.getConversationHistory(USER, NAME)],
    ['updateContactProfile', () => archaeology.updateContactProfile(USER, NAME, {})],
    ['getContactProfile', () => archaeology.getContactProfile(USER, NAME)],
  ])('%s logs its store failure without the name', async (_fn, run) => {
    h.useFailing = true;
    await run();
    expectNoName();
    expect(h.calls.map((c) => c.level)).toContain('warn');
  });
});
