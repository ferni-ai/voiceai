/**
 * REMINDER_REPEATS: "every Monday at 9" keeps coming round. The delivery job
 * settles an occurrence, and its rule's next one goes on the schedule through
 * createReminder, once, on the same channel. A cancelled rule stops the chain;
 * flag off, nothing repeats (the old behaviour: the first one only).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore, type Row } from './fake-firestore.js';

let rows: Row[] = [];
let db = fakeFirestore(rows);
vi.mock('../../superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => db,
  cleanForFirestore: <T>(data: T): T => data,
}));
vi.mock('../../outreach/unified-delivery.js', () => ({
  getChannelStatus: vi.fn(async () => ({
    sms: { available: true },
    voice_call: { available: true },
    email: { available: true },
    push: { available: false },
    in_app: { available: true },
  })),
}));
const deliver = vi.fn(async () => 'sent' as const);
vi.mock('../reminder-scheduler.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../reminder-scheduler.js')>()),
  deliverReminderOutcome: deliver,
}));
vi.mock('../../superhuman/semantic-intelligence/promise-keeper.js', () => ({
  settleReminderPromise: vi.fn(async () => undefined),
  sweepOverduePromises: vi.fn(async () => ({ checked: 0, missed: 0 })),
}));

const { deliverDueReminders } = await import('../reminder-delivery-job.js');
const { tagOccurrence, cancelPendingRepeats } = await import('../reminder-repeats.js');
const clean = <T>(data: T): T => data;

const UID = 'uid-repeat';
const ZONE = 'America/New_York';
// Monday 2027-01-04 09:00 New York = 14:00Z
const MON_9 = Date.parse('2027-01-04T14:00:00.000Z');
const WEEK = 7 * 24 * 60 * 60 * 1000;

function seed(rule: Record<string, unknown> = {}): void {
  rows.push({
    id: 'rule-1',
    userId: UID,
    collection: 'recurring_reminders',
    data: { active: true, message: 'Water the plants', pattern: { type: 'weekly', dayOfWeek: 1 }, time: '09:00', timezone: ZONE, ...rule }, // prettier-ignore
  });
  rows.push({
    id: 'rem-1',
    userId: UID,
    collection: 'reminders',
    data: { userId: UID, message: 'Water the plants', scheduledFor: new Date(MON_9).toISOString(), timezone: ZONE, deliveryMethod: 'call', deliveryAddress: '+15555550123', addressSource: 'verified-own', status: 'pending', attempts: 0, createdBy: 'ferni' }, // prettier-ignore
  });
}
const pendingReminders = () =>
  rows.filter((r) => r.collection === 'reminders' && r.data.status === 'pending');

/** The seeded rule's row (seed() always writes it). */
const ruleRow = (): (typeof rows)[number] => {
  const row = rows.find((r) => r.id === 'rule-1');
  if (!row) throw new Error('rule-1 was not seeded');
  return row;
};

beforeEach(async () => {
  rows = [];
  db = fakeFirestore(rows);
  deliver.mockClear();
  process.env.REMINDER_REPEATS = 'on';
  seed();
  await tagOccurrence(db as never, clean, { owner: UID, reminderId: 'rem-1', recurringId: 'rule-1', scheduledFor: MON_9 }); // prettier-ignore
});
afterEach(() => {
  delete process.env.REMINDER_REPEATS;
});

describe('REMINDER_REPEATS=on', () => {
  it('a delivered occurrence puts next Monday 9:00 on the schedule, same channel and number', async () => {
    await deliverDueReminders({ now: new Date(MON_9 + 60_000) });
    const next = pendingReminders();
    expect(next).toHaveLength(1);
    expect(Date.parse(String(next[0]?.data.scheduledFor))).toBe(MON_9 + WEEK);
    expect(next[0]?.data).toMatchObject({ deliveryMethod: 'call', deliveryAddress: '+15555550123', recurringId: 'rule-1', message: 'Water the plants' }); // prettier-ignore
  });

  it('the next run delivers that one and schedules the week after (the chain keeps going)', async () => {
    await deliverDueReminders({ now: new Date(MON_9 + 60_000) });
    await deliverDueReminders({ now: new Date(MON_9 + WEEK + 60_000) });
    const next = pendingReminders();
    expect(next).toHaveLength(1);
    expect(Date.parse(String(next[0]?.data.scheduledFor))).toBe(MON_9 + 2 * WEEK);
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it('two due repeating reminders in one run each get their next occurrence', async () => {
    const copy = (id: string, data: Record<string, unknown>): void => {
      const from = rows.find((r) => r.id === id.replace('2', '1'));
      if (from) rows.push({ ...from, id, data: { ...from.data, ...data } });
    };
    copy('rule-2', { message: 'Call the dentist' });
    copy('rem-2', { message: 'Call the dentist' });
    await tagOccurrence(db as never, clean, { owner: UID, reminderId: 'rem-2', recurringId: 'rule-2', scheduledFor: MON_9 }); // prettier-ignore
    await deliverDueReminders({ now: new Date(MON_9 + 60_000) });
    const next = pendingReminders();
    expect(next.map((r) => r.data.recurringId).sort()).toEqual(['rule-1', 'rule-2']);
    expect(next.map((r) => Date.parse(String(r.data.scheduledFor)))).toEqual([MON_9 + WEEK, MON_9 + WEEK]); // prettier-ignore
  });

  it('a missed occurrence (found late) still schedules the next one', async () => {
    await deliverDueReminders({ now: new Date(MON_9 + 3 * 60 * 60 * 1000) });
    expect(deliver).not.toHaveBeenCalled();
    expect(pendingReminders()).toHaveLength(1);
  });

  it('two settles of one occurrence schedule one next, not two', async () => {
    const { scheduleNextRepeat } = await import('../reminder-repeats.js');
    const settled = { owner: UID, reminderId: 'rem-1', data: { recurringId: 'rule-1', scheduledFor: new Date(MON_9).toISOString(), deliveryMethod: 'call', deliveryAddress: '+15555550123' } }; // prettier-ignore
    const now = new Date(MON_9 + 60_000);
    expect(await scheduleNextRepeat(db as never, clean, settled, now)).toBe('scheduled');
    expect(await scheduleNextRepeat(db as never, clean, settled, now)).toBe('already');
    expect(pendingReminders().filter((r) => r.id !== 'rem-1')).toHaveLength(1);
  });

  it('a cancelled rule stops the chain, and its scheduled next one is cancelled', async () => {
    await deliverDueReminders({ now: new Date(MON_9 + 60_000) });
    ruleRow().data.active = false;
    expect(await cancelPendingRepeats(db as never, clean, UID, 'rule-1')).toBe(1);
    expect(pendingReminders()).toHaveLength(0);
  });

  it('biweekly skips the week in between', async () => {
    ruleRow().data.pattern = { type: 'biweekly', dayOfWeek: 1 };
    await deliverDueReminders({ now: new Date(MON_9 + 60_000) });
    expect(Date.parse(String(pendingReminders()[0]?.data.scheduledFor))).toBe(MON_9 + 2 * WEEK);
  });
});

describe('REMINDER_REPEATS off', () => {
  it('a delivered occurrence schedules nothing after it', async () => {
    delete process.env.REMINDER_REPEATS;
    await deliverDueReminders({ now: new Date(MON_9 + 60_000) });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(pendingReminders()).toHaveLength(0);
  });
});
