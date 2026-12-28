/**
 * REMINDER_REPEATS: recurringReminder marks its first occurrence as part of the
 * rule (so the delivery job schedules the next) and tells Ferni it repeats.
 * Off, or when the mark can't be written, it says plainly that it won't repeat.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tagged = vi.hoisted(() => [] as Array<unknown[]>);
let tagFails = false;
vi.mock('../../../../services/scheduling/reminder-scheduler.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../services/scheduling/reminder-scheduler.js')>()), // prettier-ignore
  createReminder: vi.fn(async (params: Record<string, unknown>) => ({ id: 'rem-1', ...params })),
}));
vi.mock('../../../../services/scheduling/reminder-repeats.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../services/scheduling/reminder-repeats.js')>()), // prettier-ignore
  tagOccurrence: vi.fn(async (...a: unknown[]) => {
    if (tagFails) throw new Error('NOT_FOUND');
    tagged.push(a);
  }),
}));
vi.mock('../../../../services/superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => ({}),
}));
vi.mock('../../../../memory/firestore-store.js', () => ({
  getFirestoreStore: () => ({ getDatabase: async () => { throw new Error('no Firestore'); } }), // prettier-ignore
}));

const { advancedReminderDefinitions } = await import('../advanced-reminders.js');
type Exec = { execute: (args: Record<string, unknown>) => Promise<string> };
const everyMonday = async (): Promise<string> => {
  const def = advancedReminderDefinitions.find((d) => d.id === 'recurringReminder')!;
  const tool = def.create({ agentId: 'ferni', agentDisplayName: 'Ferni', userId: 'u-1' } as never);
  return (tool as unknown as Exec).execute({ message: 'Water the plants', pattern: 'weekly', dayOfWeek: 1, time: '9am' }); // prettier-ignore
};

beforeEach(() => {
  tagged.length = 0;
  tagFails = false;
  process.env.REMINDER_REPEATS = 'on';
});
afterEach(() => {
  delete process.env.REMINDER_REPEATS;
});

describe('recurringReminder with REMINDER_REPEATS', () => {
  it("on: marks the first reminder as the rule's and says it repeats every Monday", async () => {
    const reply = await everyMonday();
    expect(tagged).toHaveLength(1);
    expect(tagged[0]?.slice(1, 3)).toEqual(['u-1', 'rem-1']);
    expect(reply).toContain('every Monday');
    expect(reply).not.toMatch(/does not repeat|aren't supported/);
  });

  it('on, but the mark fails: says it will not repeat (never a false promise)', async () => {
    tagFails = true;
    expect(await everyMonday()).toMatch(/does not repeat/);
  });

  it('off: no mark, and it says it does not repeat', async () => {
    delete process.env.REMINDER_REPEATS;
    expect(await everyMonday()).toMatch(/does not repeat/);
    expect(tagged).toHaveLength(0);
  });
});
