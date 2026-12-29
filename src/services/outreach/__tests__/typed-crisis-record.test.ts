/**
 * CRISIS_TYPED_RECORD: a crisis text or email keeps the call's own wordless crisis record, so
 * the next call's crisis state (hadRecentCrisis) and the texts' quiet period know of it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const stores = new Map<string, Array<Record<string, unknown>>>();
  const docsOf = (uid: string, name: string) => {
    const key = `${uid}/${name}`;
    const docs = stores.get(key) ?? [];
    stores.set(key, docs);
    return docs;
  };
  const query = (docs: Array<Record<string, unknown>>) => {
    let rows = [...docs];
    const chain = {
      where: (field: string, _op: string, value: string) => {
        rows = rows.filter((d) => String(d[field]) >= value);
        return chain;
      },
      orderBy: (field: string, dir: 'asc' | 'desc') => {
        rows.sort((a, b) => String(a[field]).localeCompare(String(b[field])));
        if (dir === 'desc') rows.reverse();
        return chain;
      },
      limit: (n: number) => {
        rows = rows.slice(0, n);
        return chain;
      },
      get: async () => ({ docs: rows.map((d) => ({ data: () => structuredClone(d) })) }),
      add: async (doc: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(doc)) {
          if (v === undefined) throw new Error(`undefined Firestore value (${k})`);
        }
        docs.push(doc);
      },
    };
    return chain;
  };
  const db = {
    collection: () => ({
      doc: (uid: string) => ({ collection: (name: string) => query(docsOf(uid, name)) }),
    }),
  };
  return { db, stores };
});

vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => fake.db }));
vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => fake.db }));

import { forgetRecentCrisis, hadRecentCrisis } from '../../human-transfer/index.js';
import { quietHereUntil } from '../../human-transfer/crisis-signals.js';
import { recordEmailCrisis, recordTextCrisis } from '../typed-crisis-record.js';

const ON = { CRISIS_TYPED_RECORD: 'on' };
const OFF = { CRISIS_TYPED_RECORD: 'off' };
const PHONE = '+15555550123';
const notHeld = { accountOf: async () => 'u-texter', held: async () => false };

afterEach(() => {
  fake.stores.clear();
  forgetRecentCrisis('u-texter');
  forgetRecentCrisis('u-emailer');
});

describe('CRISIS_TYPED_RECORD', () => {
  it('a crisis text, then a call: the call starts with a recent crisis', async () => {
    expect((await hadRecentCrisis('u-texter', 7)).hasCrisis).toBe(false);
    forgetRecentCrisis('u-texter');
    expect(await recordTextCrisis(PHONE, ON, notHeld)).toBe(true);
    const recent = await hadRecentCrisis('u-texter', 7);
    expect(recent.hasCrisis).toBe(true);
    expect(recent.lastCrisis?.escalationType).toMatch(/^crisis_/);
  });

  it('a crisis email, then a call: the call starts with a recent crisis', async () => {
    expect(await recordEmailCrisis('u-emailer', false, ON)).toBe(true);
    expect((await hadRecentCrisis('u-emailer', 7)).hasCrisis).toBe(true);
  });

  it("the record holds none of the person's words", async () => {
    await recordTextCrisis(PHONE, ON, notHeld);
    const [doc] = fake.stores.get('u-texter/crisis_signals') ?? [];
    expect(Object.keys(doc ?? {}).sort()).toEqual(['signals', 'timestamp']);
    expect(JSON.stringify(doc)).not.toMatch(/text|transcript|said/i);
  });

  it('flag off: nothing is kept, and the call starts as before', async () => {
    const accountOf = vi.fn(async () => 'u-texter');
    expect(await recordTextCrisis(PHONE, OFF, { accountOf })).toBe(false);
    expect(await recordEmailCrisis('u-emailer', false, OFF)).toBe(false);
    expect(accountOf).not.toHaveBeenCalled();
    expect(fake.stores.size).toBe(0);
  });

  it('a held caller keeps only a quiet time, no crisis record', async () => {
    const keepQuietTime = vi.fn(async () => undefined);
    const held = { accountOf: async () => 'u-texter', held: async () => true, keepQuietTime };
    expect(await recordTextCrisis(PHONE, ON, held, 1_000)).toBe(true);
    expect(await recordEmailCrisis('u-emailer', true, ON, { keepQuietTime }, 1_000)).toBe(true);
    expect(keepQuietTime).toHaveBeenCalledWith('u-texter', 1_000 + 14 * 86_400_000);
    expect(keepQuietTime).toHaveBeenCalledWith('u-emailer', 1_000 + 14 * 86_400_000);
    expect(fake.stores.size).toBe(0);
  });

  it('a stranger or an unreadable account keeps nothing and never throws', async () => {
    expect(await recordTextCrisis(PHONE, ON, { accountOf: async () => null })).toBe(false);
    const boom = async (): Promise<string | null> => {
      throw new Error('read failed');
    };
    expect(await recordTextCrisis(PHONE, ON, { accountOf: boom })).toBe(false);
    expect(fake.stores.size).toBe(0);
  });

  it('a failed write holds the quiet in this process', async () => {
    const keepRecord = async (): Promise<boolean> => false;
    expect(await recordTextCrisis(PHONE, ON, { ...notHeld, keepRecord }, Date.now())).toBe(false);
    expect(quietHereUntil('u-texter')).toBeGreaterThan(Date.now());
  });

  it('a slow write returns within a second', async () => {
    vi.useFakeTimers();
    const keepRecord = async (): Promise<boolean> => new Promise<boolean>(() => {});
    const done = recordTextCrisis(PHONE, ON, { ...notHeld, keepRecord });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await done).toBe(false);
    vi.useRealTimers();
  });
});
