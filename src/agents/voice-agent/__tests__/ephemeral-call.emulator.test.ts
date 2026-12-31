/**
 * A call that keeps nothing leaves nothing, on the Firestore emulator (EPHEMERAL_CALL).
 *
 * The person and the call's throwaway subject each get a document in every store
 * account deletion walks (ERASED_STORES), with one under it. A write lands between the
 * two erase passes, as a closing write from another shutdown callback would. Then the
 * real erase runs: nothing may name the throwaway subject, and every one of the person's
 * documents is still there, unchanged.
 */
import type { CollectionReference, DocumentReference, Firestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ERASED_STORES, storeLabel } from '../../../services/platform/user-stores.js';
import { eraseUserRecord } from '../../../services/platform/erase-user-record.js';
import { eraseEphemeralSubject, finishLeftoverCalls } from '../ephemeral-call.js';
import { markEphemeralCall } from '../../../services/platform/ephemeral-leftovers.js';

vi.mock('firebase-admin/app', async () => vi.importActual('firebase-admin/app'));
vi.mock('firebase-admin/firestore', async () => vi.importActual('firebase-admin/firestore'));
// A throwaway subject has no sign-in: Firebase answers user-not-found, which reads as null
vi.mock('../../../services/identity/firebase-auth.js', () => ({
  ensureFirebaseAdmin: () => true,
  getFirebaseUserOrThrow: vi.fn(async () => null),
}));

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = 'demo-ephemeral-call';
if (emulator) {
  vi.stubEnv('GCP_PROJECT_ID', PROJECT);
  vi.stubEnv('GOOGLE_CLOUD_PROJECT', PROJECT);
  vi.stubEnv('FIREBASE_PROJECT_ID', PROJECT);
  vi.stubEnv('GCLOUD_PROJECT', PROJECT);
}

let db: Firestore;

beforeAll(async () => {
  if (!emulator) return;
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {
    method: 'DELETE',
  });
  const { getAdminFirestore } = await import('../../../utils/firebase-admin-app.js');
  db = getAdminFirestore();
});

/** One document in a store and one under it, keyed the way the store's label says */
async function seed(store: string, uid: string, marker: string): Promise<void> {
  const field = /^(.+)\[(.+)\]$/.exec(store);
  let doc: DocumentReference;
  if (field) {
    const value = field[2]!
      .replace('{uid}', uid)
      .split('.')
      .reduceRight<unknown>((v, key) => ({ [key]: v }), uid);
    doc = await db.collection(field[1]!).add({ ...(value as object), marker });
  } else {
    const path = store.replace('{uid}', uid);
    doc = path.split('/').length % 2 === 0 ? db.doc(path) : db.collection(path).doc();
    await doc.set({ marker });
  }
  await doc.collection('nested').add({ marker });
}

const holds = (value: unknown, name: string): boolean =>
  typeof value === 'string'
    ? value === name
    : typeof value === 'object' &&
      value !== null &&
      Object.values(value).some((v) => holds(v, name));

/** Every document naming uid in its path or any field (or under one that does), with its data */
async function docsNaming(uid: string): Promise<Map<string, unknown>> {
  const found = new Map<string, unknown>();
  const walk = async (collections: CollectionReference[], underNamed: boolean): Promise<void> => {
    for (const collection of collections) {
      const [existing, refs] = await Promise.all([collection.get(), collection.listDocuments()]);
      const data = new Map(existing.docs.map((d) => [d.ref.path, d.data()]));
      for (const ref of refs) {
        const fields = data.get(ref.path);
        const named = underNamed || ref.path.split('/').includes(uid) || holds(fields, uid);
        if (named && fields) found.set(ref.path, fields);
        await walk(await ref.listCollections(), named);
      }
    }
  };
  await walk(await db.listCollections(), false);
  return found;
}

describe.skipIf(!emulator)('a call that keeps nothing (EPHEMERAL_CALL)', () => {
  it('erases every store for the throwaway subject, late writes included, and none of the person', async () => {
    const person = `person${Date.now()}`.padEnd(28, '0').slice(0, 28);
    const subject = `ephemeral:${Date.now()}`;
    const stores = ERASED_STORES.map(storeLabel);
    for (const store of stores) {
      await seed(store, person, 'person');
      await seed(store, subject, 'call');
    }
    const before = await docsNaming(person);
    expect(before.size).toBeGreaterThanOrEqual(stores.length);
    expect((await docsNaming(subject)).size).toBeGreaterThanOrEqual(stores.length);

    let erases = 0;
    // The real erase and check; the waits are skipped, and a closing write from another
    // shutdown callback lands right after the first erase
    const left = await eraseEphemeralSubject(subject, {
      sleep: async () => undefined,
      erase: async (id) => {
        await eraseUserRecord(id);
        erases += 1;
        if (erases === 1) await seed('bogle_users/{uid}/conversations', subject, 'late');
      },
    });

    expect(left).toEqual([]);
    expect([...(await docsNaming(subject)).keys()]).toEqual([]);
    expect(await docsNaming(person)).toEqual(before);
  });

  it("in safety mode, keeps the call's crisis records on the owner's account and erases the rest", async () => {
    const owner = `owner${Date.now()}`.padEnd(28, '0').slice(0, 28);
    const subject = `ephemeral:safety-${Date.now()}`;
    for (const store of ERASED_STORES.map(storeLabel)) await seed(store, subject, 'call');
    await db.doc(`bogle_users/${owner}`).set({ marker: 'owner' });
    const event = await db.collection('crisis_events').add({
      userId: subject,
      crisisType: 'suicidal',
      severity: 'high',
      reader: 'patterns',
      resourcesProvided: true,
      createdAt: new Date(),
    });
    await db
      .doc(`bogle_users/${subject}/crisis_signals/sig-1`)
      .set({ userId: subject, level: 'crisis', timestamp: new Date().toISOString() });
    const ownerBefore = await docsNaming(owner);

    const left = await eraseEphemeralSubject(subject, { sleep: async () => undefined }, owner);

    expect(left).toEqual([]);
    expect([...(await docsNaming(subject)).keys()]).toEqual([]);
    expect((await event.get()).data()?.userId).toBe(owner);
    const signal = await db.doc(`bogle_users/${owner}/crisis_signals/sig-1`).get();
    expect(signal.data()?.userId).toBe(owner);
    expect(signal.data()?.level).toBe('crisis');
    const ownerAfter = await docsNaming(owner);
    for (const [path, data] of ownerBefore) expect(ownerAfter.get(path)).toEqual(data);
    // Only crisis records were added to the owner (the seeded crisis_events store's too)
    const added = [...ownerAfter.keys()].filter((path) => !ownerBefore.has(path));
    expect(added.length).toBeGreaterThanOrEqual(2);
    for (const path of added) expect(path).toMatch(/^crisis_events\/|\/crisis_signals\//);
  });

  it('a later call finishes a leftover: moves its crisis record, erases it, leaves live and unmarked ones', async () => {
    const owner = `lefty${Date.now()}`.padEnd(28, '0').slice(0, 28);
    const stamp = Date.now();
    const old = `ephemeral:old-${stamp}`;
    const live = `ephemeral:live-${stamp}`;
    const unmarked = `ephemeral:unmarked-${stamp}`;
    const longAgo = new Date(Date.now() - 7 * 60 * 60 * 1000);
    await markEphemeralCall(db, old, owner, longAgo);
    await seed('bogle_users/{uid}/conversations', old, 'leftover');
    await db
      .doc(`bogle_users/${old}/crisis_signals/sig-old`)
      .set({ userId: old, level: 'crisis', timestamp: longAgo.toISOString() });
    await markEphemeralCall(db, live, owner, new Date());
    await seed('bogle_users/{uid}/conversations', live, 'live');
    await seed('bogle_users/{uid}/conversations', unmarked, 'unmarked');
    await db.doc(`bogle_users/${unmarked}`).set({ marker: 'no owner on record' });

    const finished = await finishLeftoverCalls('ephemeral:this-call');

    expect(finished).toBe(1);
    expect([...(await docsNaming(old)).keys()]).toEqual([]);
    const signal = await db.doc(`bogle_users/${owner}/crisis_signals/sig-old`).get();
    expect(signal.data()?.userId).toBe(owner);
    // a call that may still be running, and one with no owner on record, are left alone
    expect((await docsNaming(live)).size).toBeGreaterThan(0);
    expect((await docsNaming(unmarked)).size).toBeGreaterThan(0);
  });

  it('a finished erase removes the mark with the record', async () => {
    const subject = `ephemeral:marked-${Date.now()}`;
    await markEphemeralCall(db, subject, null, new Date(Date.now() - 7 * 60 * 60 * 1000));
    await seed('bogle_users/{uid}/conversations', subject, 'call');
    expect(await eraseEphemeralSubject(subject, { sleep: async () => undefined })).toEqual([]);
    expect((await db.doc(`bogle_users/${subject}`).get()).exists).toBe(false);
    expect(await finishLeftoverCalls('ephemeral:this-call')).toBe(0);
  });
});
