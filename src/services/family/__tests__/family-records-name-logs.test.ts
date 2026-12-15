/**
 * Family check-in schedules, call records, call analysis, family messages and shared context log
 * ids and counts, never a family member's name (#4978). Each runs for real against an in-memory
 * Firestore with a fictional name.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ level: string; fields: unknown }> = [];
  const docs = new Map<string, unknown>();
  // A chainable stand-in for the Firestore calls these modules make.
  const node = (path: string): Record<string, unknown> => ({
    collection: (c: string) => node(`${path}/${c}`),
    doc: (id: string) => node(`${path}/${id}`),
    set: async (data: unknown) => void docs.set(path, data),
  });
  return { calls, docs, db: node('') as unknown, llm: null as string | null };
});

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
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
  return { ...real, createLogger: () => logger, getLogger: () => logger };
});
vi.mock('../../superhuman/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => h.db,
}));
vi.mock('../../../memory/firestore-factory.js', () => ({ getFirestore: () => h.db }));
vi.mock('../../llm-utils.js', () => ({ callLLM: async () => h.llm }));

const checkin = await import('../proactive-family-checkin.js');
const { analyzeCheckinCall } = await import('../family-checkin-summary.js');
const { createFamilyMessage } = await import('../family-messages.js');
const { createShareableContext } = await import('../family-context-sharing.js');

const NAME = 'Odessa Brightwater';
const SPONSOR = 'riley-test-01';

beforeEach(() => {
  h.calls.length = 0;
  h.docs.clear();
  h.llm = null;
});

function expectNoName(): void {
  expect(h.calls.length).toBeGreaterThan(0);
  for (const c of h.calls) expect(JSON.stringify(c.fields)).not.toContain(NAME);
}

const logged = (fields: object): void =>
  expect(h.calls.map((c) => c.fields)).toContainEqual(expect.objectContaining(fields));

describe('family records: no family member name in their logs (#4978)', () => {
  it('a new schedule and its call record log their ids, never the name', async () => {
    const schedule = await checkin.createCheckinSchedule({
      sponsorUserId: SPONSOR,
      sponsoredIdentityId: 'identity-1',
      familyMemberName: NAME,
      relationship: 'grandmother',
      phoneNumber: '8015550100',
      frequency: 'weekly',
      preferredTime: '10:00',
      timezone: 'America/Denver',
      isActive: true,
      maxDurationMinutes: 10,
      leaveVoicemailIfNoAnswer: false,
    });
    const record = await checkin.createCallRecord(schedule);
    logged({ scheduleId: schedule.id, sponsorUserId: SPONSOR });
    logged({ recordId: record.id, scheduleId: schedule.id });
    expectNoName();
  });

  it('call analysis logs counts, never the name, with and without the LLM', async () => {
    const transcript = [
      { role: 'ferni', content: 'How was your week?' },
      { role: 'family_member', content: 'Good, the garden is coming along.' },
    ];
    await analyzeCheckinCall(transcript as never, NAME, 'Riley', 'grandmother');
    h.llm = JSON.stringify({ mood: 'content', summary: 'A warm chat.', topics: ['garden'] });
    await analyzeCheckinCall(transcript as never, NAME, 'Riley', 'grandmother');
    logged({ messageCount: 2 });
    logged({ mood: 'content', topicCount: 1, concernCount: 0 });
    expectNoName();
  });

  it('a family message and a shared context log their ids, never the sender', async () => {
    const message = await createFamilyMessage({
      fromIdentityId: 'identity-1',
      fromName: NAME,
      fromRelationship: 'grandmother',
      toUserId: SPONSOR,
      messageType: 'text',
      content: 'Tell Riley I said hello.',
    } as never);
    const context = await createShareableContext({
      type: 'thinking_of_you',
      fromUserId: 'identity-1',
      fromName: NAME,
      fromRelationship: 'grandmother',
      toUserId: SPONSOR,
      summary: 'Thinking of you this week.',
    } as never);
    logged({ id: message.id, toUserId: SPONSOR });
    logged({ id: context?.id, toUserId: SPONSOR });
    expectNoName();
  });
});
