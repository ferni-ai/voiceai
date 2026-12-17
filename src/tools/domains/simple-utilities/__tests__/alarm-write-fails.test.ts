/**
 * The alarm tools when Firestore refuses the write: set, delete and snooze each say they couldn't
 * and leave the store as it was, never "Saved", "Deleted" or "Snoozed". Voice answers with a
 * structured failure; chat (the productivity executor's bridge) with its text. With no Firestore
 * at all both keep using the in-memory store, as before. Real tools over an in-memory Firestore;
 * every name here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolExecutionContext } from '../../../../agents/shared/tool-executors/types.js';

const fs = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  /** `failWrites`: every set and delete rejects, as an outage does. `absent`: no Firestore. */
  const state = { failWrites: false, absent: false };
  const refuse = (): void => {
    if (state.failWrites) throw new Error('14 UNAVAILABLE');
  };
  const get = async (path: string) => ({
    docs: [...docs.entries()]
      .filter(([p]) => p.startsWith(`${path}/`))
      .map(([p, d]) => ({ id: p.split('/').pop(), data: () => structuredClone(d) })),
  });
  // Every stored alarm here is enabled, so where('enabled', '==', true) returns them all.
  const coll = (path: string): Record<string, unknown> => ({
    doc: (id: string) => doc(`${path}/${id}`),
    get: async () => get(path),
    where: () => ({ get: async () => get(path) }),
  });
  const doc = (path: string): Record<string, unknown> => ({
    collection: (name: string) => coll(`${path}/${name}`),
    set: async (data: Record<string, unknown>) => {
      refuse();
      docs.set(path, structuredClone(data));
    },
    delete: async () => {
      refuse();
      docs.delete(path);
    },
  });
  return { docs, state, db: { collection: (name: string) => coll(name) } };
});

vi.mock('../../../../services/superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => (fs.state.absent ? null : fs.db),
}));

const { alarmToolDefinitions, loadAlarms } = await import('../alarm-tools.js');
const { productivityExecutor } =
  await import('../../../../agents/shared/tool-executors/productivity-executor.js');

let n = 0;
let uid = '';
beforeEach(() => {
  uid = `riley-test-alarm-${++n}`;
});
afterEach(() => {
  Object.assign(fs.state, { failWrites: false, absent: false });
  vi.useRealTimers();
});

async function voice(id: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const def = alarmToolDefinitions.find((d) => d.id === id);
  if (!def) throw new Error(`no tool ${id}`);
  const tool = def.create({ userId: uid } as never) as {
    execute: (a: unknown, o: unknown) => Promise<unknown>;
  };
  return tool.execute(args, {});
}

/** The chat path: the productivity executor, as the text-chat tool loop calls it. */
const chat = async (fn: string, args: Record<string, unknown> = {}): Promise<string> =>
  String(await productivityExecutor.execute(fn, args, { userId: uid } as ToolExecutionContext));

const stored = (): Array<Record<string, unknown>> =>
  [...fs.docs.entries()]
    .filter(([p]) => p.startsWith(`bogle_users/${uid}/alarms/`))
    .map(([, d]) => d);

/** One alarm at 07:00, saved while Firestore still takes writes. */
async function seedSevenAm(): Promise<void> {
  await voice('setAlarm', { time: '7am', label: 'fern run', repeat: 'daily' });
  expect(stored()).toHaveLength(1);
}

/** Pins the clock to 07:02 today, so the 07:00 alarm is the one a snooze finds. */
function sevenOhTwo(): void {
  const now = new Date();
  now.setHours(7, 2, 0, 0);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
}

const failed = (error: string) => ({ success: false, error, code: 'NOT_SAVED' });

describe('alarm tools, Firestore refuses the write', () => {
  it('setAlarm says nothing is set, and nothing is stored', async () => {
    fs.state.failWrites = true;
    const out = await voice('setAlarm', { time: '7am', label: 'fern run' });
    expect(out).toEqual(failed("I couldn't save that alarm, so nothing is set."));
    fs.state.failWrites = false;
    expect(stored()).toEqual([]);
    expect(await loadAlarms(uid)).toEqual([]);
  });

  it.each(['1', '7am', 'fern run'])('deleteAlarm %j says it is still set', async (query) => {
    await seedSevenAm();
    fs.state.failWrites = true;
    const out = await voice('deleteAlarm', { query });
    expect(out).toEqual(failed("I couldn't delete that alarm, so it's still set."));
    expect(stored()).toHaveLength(1);
  });

  it('deleteAlarm "all" says how many are still set', async () => {
    await seedSevenAm();
    fs.state.failWrites = true;
    const out = await voice('deleteAlarm', { query: 'all' });
    expect(out).toEqual(failed("I couldn't delete 1 of them, so they're still set."));
    expect(stored()).toHaveLength(1);
  });

  it('snoozeAlarm says nothing changed, and the alarm is not snoozed', async () => {
    await seedSevenAm();
    sevenOhTwo();
    fs.state.failWrites = true;
    const out = await voice('snoozeAlarm', { minutes: 5 });
    expect(out).toEqual(failed("I couldn't snooze that alarm, so nothing changed."));
    expect(stored()[0]).not.toHaveProperty('snoozedUntil');
  });
});

describe('chat alarm tools, Firestore refuses the write', () => {
  it('deleteAlarm says it is still set', async () => {
    await seedSevenAm();
    fs.state.failWrites = true;
    expect(await chat('deleteAlarm', { query: 'fern run' })).toBe(
      "I couldn't delete that alarm, so it's still set."
    );
    expect(stored()).toHaveLength(1);
  });

  it('deleteAlarm "all" says how many are still set', async () => {
    await seedSevenAm();
    fs.state.failWrites = true;
    expect(await chat('deleteAlarm', { query: 'all' })).toBe(
      "I couldn't delete 1 of them, so they're still set."
    );
    expect(stored()).toHaveLength(1);
  });

  it('snoozeAlarm says nothing changed, and the alarm is not snoozed', async () => {
    await seedSevenAm();
    sevenOhTwo();
    fs.state.failWrites = true;
    expect(await chat('snoozeAlarm', { minutes: 5 })).toBe(
      "I couldn't snooze that alarm, so nothing changed."
    );
    expect(stored()[0]).not.toHaveProperty('snoozedUntil');
  });
});

describe('alarm tools, no Firestore at all: the in-memory store, as before', () => {
  it('set, snooze and delete each say done and change the in-memory alarm', async () => {
    fs.state.absent = true;
    expect(await voice('setAlarm', { time: '7am', label: 'fern run' })).toMatch(
      /^Saved an alarm for 7 AM/
    );
    expect((await loadAlarms(uid)).map((a) => a.label)).toEqual(['fern run']);
    sevenOhTwo();
    expect(await voice('snoozeAlarm', { minutes: 5 })).toMatch(/Snoozed for 5 minutes/);
    expect((await loadAlarms(uid))[0]?.snoozedUntil).toBe(Date.now() + 5 * 60_000);
    vi.useRealTimers();
    expect(await voice('deleteAlarm', { query: 'fern run' })).toMatch(/^Deleted alarm "fern run"/);
    expect(await loadAlarms(uid)).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it('chat snooze and delete say done and change the in-memory alarm', async () => {
    fs.state.absent = true;
    await voice('setAlarm', { time: '7am', label: 'fern run' });
    sevenOhTwo();
    expect(await chat('snoozeAlarm', { minutes: 5 })).toMatch(/^Snoozed for 5 minutes/);
    expect((await loadAlarms(uid))[0]?.snoozedUntil).toBe(Date.now() + 5 * 60_000);
    vi.useRealTimers();
    expect(await chat('deleteAlarm', { query: 'fern run' })).toBe('Deleted alarm for 07:00.');
    expect(await loadAlarms(uid)).toEqual([]);
  });
});
