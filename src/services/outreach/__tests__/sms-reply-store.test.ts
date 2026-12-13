/**
 * Durable Firestore SMS Rate-Limit Store (`SMS_RATE_LIMIT_FIRESTORE`) tests.
 * Proves flag-off parity, cold-start survival across module reloads, fail-closed
 * behavior on Firestore unavailability, and 0-residual-doc GDPR erasure + export.
 * Fictional fixtures only (Sam Rivera).
 */

import { describe, expect, it, vi } from 'vitest';
import { allowDurableSmsReply } from '../sms-reply-store.js';
import { ERASED_STORES } from '../../platform/user-stores.js';
import { OWNED_ELSEWHERE } from '../../platform/user-records-owned-elsewhere.js';
import { EXPORTED_STORES } from '../../platform/user-records-export.js';
import { eraseUserRecord, findUserRecordRemnants } from '../../platform/erase-user-record.js';

/** Minimal durable Firestore fake persisting across vi.resetModules() cold starts. */
function makeDurableFakeFirestore() {
  const docs = new Map<string, Record<string, unknown>>();

  const makeDocRef = (col: string, id: string) => {
    const key = `${col}/${id}`;
    return {
      id,
      path: key,
      async get() {
        const data = docs.get(key);
        return {
          id,
          exists: data !== undefined,
          data: () => (data ? { ...data } : undefined),
          ref: makeDocRef(col, id),
        };
      },
      async set(payload: Record<string, unknown>, opts?: { merge?: boolean }) {
        const prev = opts?.merge ? (docs.get(key) ?? {}) : {};
        docs.set(key, { ...prev, ...payload });
      },
      async delete() {
        docs.delete(key);
      },
      async listCollections() {
        return [];
      },
      collection(sub: string) {
        return makeCollectionRef(`${key}/${sub}`);
      },
    };
  };

  const makeCollectionRef = (col: string) => ({
    doc(id: string) {
      return makeDocRef(col, id);
    },
    where(field: string, _op: string, value: unknown) {
      return {
        limit() {
          return this;
        },
        async get() {
          const matched = [...docs.entries()]
            .filter(
              ([k, v]) =>
                k.startsWith(`${col}/`) &&
                k.slice(col.length + 1).indexOf('/') === -1 &&
                v[field] === value
            )
            .map(([k, v]) => {
              const id = k.slice(col.length + 1);
              return { id, exists: true, data: () => ({ ...v }), ref: makeDocRef(col, id) };
            });
          return { empty: matched.length === 0, docs: matched };
        },
      };
    },
    async listDocuments() {
      return [...docs.keys()]
        .filter((k) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes('/'))
        .map((k) => makeDocRef(col, k.slice(col.length + 1)));
    },
  });

  const db = {
    collection: (name: string) => makeCollectionRef(name),
    async recursiveDelete(ref: { path: string }) {
      docs.delete(ref.path);
      for (const k of [...docs.keys()]) {
        if (k.startsWith(`${ref.path}/`)) docs.delete(k);
      }
    },
    async runTransaction<T>(
      fn: (tx: {
        get: (
          ref: ReturnType<typeof makeDocRef>
        ) => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
        set: (
          ref: ReturnType<typeof makeDocRef>,
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => void;
      }) => Promise<T>
    ): Promise<T> {
      const pending: Array<() => Promise<void>> = [];
      const tx = {
        get: (ref: ReturnType<typeof makeDocRef>) => ref.get(),
        set: (
          ref: ReturnType<typeof makeDocRef>,
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => {
          pending.push(() => ref.set(data, opts));
        },
      };
      const result = await fn(tx);
      for (const write of pending) await write();
      return result;
    },
  };

  return { db: db as unknown as FirebaseFirestore.Firestore, docs };
}

describe('Durable Firestore SMS Rate-Limit Store (SMS_RATE_LIMIT_FIRESTORE)', () => {
  it('preserves flag-off parity without touching Firestore when SMS_RATE_LIMIT_FIRESTORE is off', async () => {
    const { db, docs } = makeDurableFakeFirestore();
    const env = { SMS_RATE_LIMIT_FIRESTORE: 'off' };
    expect(await allowDurableSmsReply('uid-sam-1', { db, cap: 1, env })).toBe(true);
    expect(await allowDurableSmsReply('uid-sam-1', { db, cap: 1, env })).toBe(true);
    expect(docs.size).toBe(0);
  });

  it('survives cold start / in-process module reset mid-burst and blocks excess sends', async () => {
    const { db, docs } = makeDurableFakeFirestore();
    const env = { SMS_RATE_LIMIT_FIRESTORE: 'on' };
    const t0 = 1_760_000_000_000;

    // First 2 replies in burst succeed (cap = 3)
    expect(await allowDurableSmsReply('uid-sam-1', { db, nowMs: t0, cap: 3, env })).toBe(true);
    expect(await allowDurableSmsReply('uid-sam-1', { db, nowMs: t0 + 1000, cap: 3, env })).toBe(
      true
    );

    // Simulate process cold start: completely wipe in-process module cache and re-import
    vi.resetModules();
    const freshMod = await import('../sms-reply-store.js');

    // 3rd reply reaches cap; 4th duplicate reply MUST be blocked by durable Firestore state
    expect(
      await freshMod.allowDurableSmsReply('uid-sam-1', { db, nowMs: t0 + 2000, cap: 3, env })
    ).toBe(true);
    expect(
      await freshMod.allowDurableSmsReply('uid-sam-1', { db, nowMs: t0 + 3000, cap: 3, env })
    ).toBe(false);

    expect(docs.has('sms_rate_limits/uid-sam-1')).toBe(true);

    // After the 1-hour window expires, sending is allowed again
    expect(
      await freshMod.allowDurableSmsReply('uid-sam-1', {
        db,
        nowMs: t0 + 3_600_001,
        cap: 3,
        env,
      })
    ).toBe(true);
  });

  it('fails closed when Firestore is unavailable and flag is on', async () => {
    const env = { SMS_RATE_LIMIT_FIRESTORE: 'on' };
    expect(await allowDurableSmsReply('uid-sam-1', { db: null, env })).toBe(false);
  });

  it('registers sms_rate_limits in GDPR erasure & export stores and leaves 0 residual docs after erasure', async () => {
    expect(ERASED_STORES).toContainEqual({ collection: 'sms_rate_limits', doc: 'uid' });
    expect(OWNED_ELSEWHERE).toContainEqual({ collection: 'sms_rate_limits', doc: 'uid' });
    expect(EXPORTED_STORES.sms_rate_limits).toEqual([]);

    const { db, docs } = makeDurableFakeFirestore();
    const env = { SMS_RATE_LIMIT_FIRESTORE: 'on' };
    const uid = 'uid-sam-erase';

    expect(await allowDurableSmsReply(uid, { db, nowMs: 1_760_000_000_000, cap: 5, env })).toBe(
      true
    );
    expect(docs.has(`sms_rate_limits/${uid}`)).toBe(true);

    const smsOnlyStores = ERASED_STORES.filter((s) => s.collection === 'sms_rate_limits');
    expect(smsOnlyStores).toHaveLength(1);

    await eraseUserRecord(uid, db, smsOnlyStores, []);
    const remnants = await findUserRecordRemnants(db, uid, smsOnlyStores);
    expect(remnants).toEqual([]);
    expect(docs.has(`sms_rate_limits/${uid}`)).toBe(false);
  });
});
