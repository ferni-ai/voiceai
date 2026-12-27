/**
 * What was saved of a guest goes with their owner's account, on the real Firestore emulator:
 * the queries are id ranges, whose ordering a fake would only assume.
 * Every id is invented.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// vitest.config.unit.ts's setup mocks firebase-admin; this test runs on the real emulator
vi.unmock('firebase-admin/app');
vi.unmock('firebase-admin/firestore');
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../../../utils/firebase-admin-app.js';
import type { ErasureKeys } from '../erasure-keys.js';
import { KEYED_STORES } from '../erase-other-keys.js';
import { eraseUserRecord } from '../erase-user-record.js';
import { ERASED_STORES, storeLabel } from '../user-stores.js';

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
process.env.GCLOUD_PROJECT ??= 'demo-guest-voiceprints';
/** In the order account deletion runs them: the household says whose guests the others are */
const LABELS = ['guests hh_{uid}_*', 'voice_households/{uid} owned by a guest'];

let db: Firestore;

beforeAll(() => {
  if (!emulator) return;
  db = getAdminFirestore();
});

beforeEach(async () => {
  if (!emulator) return;
  const collections = await db.listCollections();
  await Promise.all(collections.map(async (c) => db.recursiveDelete(c)));
});

const keysFor = (userId: string, linkedUserIds: string[] = []): ErasureKeys => ({
  userId,
  linkedUserIds,
  phones: [],
  emails: [],
  sponsoredIdentityIds: [],
  stripeCustomerIds: [],
});

/** A saved profile with one sample; like production, no bogle_users/{id} document */
async function saveVoiceprint(id: string): Promise<void> {
  const profile = db.doc(`bogle_users/${id}/voice_profile/profile`);
  await profile.set({ userId: id, centroid: [0.1, 0.2] });
  await profile.collection('samples').add({ embedding: [0.1, 0.2] });
}

async function savedVoiceprints(): Promise<{ profiles: string[]; samples: string[] }> {
  const [profiles, samples] = await Promise.all([
    db.collectionGroup('voice_profile').get(),
    db.collectionGroup('samples').get(),
  ]);
  const owner = (path: string): string => path.split('/')[1] ?? '';
  return {
    profiles: profiles.docs.map((d) => owner(d.ref.path)).sort(),
    samples: samples.docs.map((d) => owner(d.ref.path)).sort(),
  };
}

describe.skipIf(!emulator)('guest voiceprints on account deletion', () => {
  const stores = LABELS.map((label) => {
    const found = KEYED_STORES.find((s) => s.label === label);
    if (!found) throw new Error(`no keyed store ${label}`);
    return found;
  });
  const store = {
    erase: async (on: Firestore, keys: ErasureKeys): Promise<void> => {
      await stores[0].erase(on, keys);
      await stores[1].erase(on, keys);
    },
    remains: async (on: Firestore, keys: ErasureKeys): Promise<boolean> =>
      (await Promise.all(stores.map(async (s) => s.remains(on, keys)))).includes(true),
  };

  it("erases every guest of the person and their linked phone profile, never another owner's", async () => {
    // uidA2 sorts before uidA_, uidAb after it
    const kept = ['hh_uidA2_mom', 'hh_uidAb_mom', 'hh_uidB_mom', 'hh_uid_mom', 'uidA', 'uidB'];
    const erased = ['hh_uidA_mom', 'hh_uidA_9_lives', 'hh_uidA_zoe', 'hh_phone:+15550100_dad'];
    await Promise.all([...kept, ...erased].map(saveVoiceprint));
    const keys = keysFor('uidA', ['phone:+15550100']);

    expect(await store.remains(db, keys)).toBe(true);
    await store.erase(db, keys);

    expect(await store.remains(db, keys)).toBe(false);
    expect(await savedVoiceprints()).toEqual({ profiles: kept.sort(), samples: kept.sort() });
  });

  describe('when an id also fits a longer uid (uidA guest "9 lives", or uidA_9 guest "lives")', () => {
    const id = 'hh_uidA_9_lives';
    const profileLeft = async (): Promise<boolean> =>
      (await db.doc(`bogle_users/${id}/voice_profile/profile`).get()).exists;
    const household = async (uid: string, ownerId: string, guests: string[]): Promise<unknown> =>
      db
        .doc(`voice_households/household_${uid}`)
        .set({ ownerId, members: guests.map((userId) => ({ userId })) });
    const eraseA = async (): Promise<void> => {
      await store.erase(db, keysFor('uidA'));
      expect(await store.remains(db, keysFor('uidA'))).toBe(false);
    };

    beforeEach(async () => {
      if (!emulator) return;
      await saveVoiceprint(id);
      await db.doc('vectors/v_lives').set({ metadata: { userId: id } });
    });

    it.each([
      ['their account', async () => db.doc('bogle_users/uidA_9').set({ name: 'Other' })],
      ['their household', async () => household('uidA_9', id, [id])],
    ])("leaves uidA_9's guest in place, known by %s", async (_what, seed) => {
      await seed();
      await db.doc('bogle_users/uidA').set({ name: 'Owner' });
      await household('uidA', 'hh_uidA_mom', ['hh_uidA_mom']);
      await eraseA();
      expect(await profileLeft()).toBe(true);
      expect((await db.doc('vectors/v_lives').get()).exists).toBe(true);
      const other = await db.doc('voice_households/household_uidA_9').get();
      expect(other.exists).toBe(_what === 'their household');
      // and uidA_9's own deletion takes it
      await store.erase(db, keysFor('uidA_9'));
      expect(await profileLeft()).toBe(false);
    });

    it("erases uidA's guest when their household lists it, though uidA_9 has an account", async () => {
      await db.doc('bogle_users/uidA_9').set({ name: 'Other' });
      await household('uidA', 'uidA', ['uidA', id]);
      await eraseA();
      expect(await profileLeft()).toBe(false);
    });

    it("leaves uidA's guest in place when uidA_9 is deleted, if uidA's household lists it", async () => {
      await household('uidA', 'uidA', ['uidA', id]);
      await store.erase(db, keysFor('uidA_9'));
      expect(await store.remains(db, keysFor('uidA_9'))).toBe(false);
      expect(await profileLeft()).toBe(true);
    });

    it.each([
      ['the person', 'uidA'],
      ['the guest', id],
    ])(
      'a retried deletion still knows whose guest it was (household owned by %s)',
      async (_who, ownerId) => {
        await db.doc('bogle_users/uidA_9').set({ name: 'Other' });
        await household('uidA', ownerId, [id]);
        const recursiveDelete = db.recursiveDelete.bind(db);
        const failing = vi.spyOn(db, 'recursiveDelete').mockImplementation(async (ref, ...rest) => {
          if (ref.path === 'vectors/v_lives') throw new Error('unavailable');
          return recursiveDelete(ref as FirebaseFirestore.DocumentReference, ...rest);
        });
        const byUid = ERASED_STORES.filter((s) => storeLabel(s) === 'voice_households[ownerId]');
        expect(byUid).toHaveLength(1);
        const erase = async (): Promise<void> => eraseUserRecord('uidA', db, byUid, stores);
        await expect(erase()).rejects.toThrow('not fully erased');
        failing.mockRestore();
        expect((await db.doc('voice_households/household_uidA').get()).exists).toBe(true);

        await erase();
        expect((await db.doc('vectors/v_lives').get()).exists).toBe(false);
        expect((await db.doc('voice_households/household_uidA').get()).exists).toBe(false);
        expect(await profileLeft()).toBe(false);
      }
    );
  });

  it('erases a sample whose profile is already gone', async () => {
    const sample = (id: string): string => `bogle_users/${id}/voice_profile/profile/samples/s1`;
    const [left, others] = [sample('hh_uidA_mom'), sample('hh_uidAb_mom')];
    await Promise.all([left, others].map(async (path) => db.doc(path).set({ embedding: [0.1] })));

    expect(await store.remains(db, keysFor('uidA'))).toBe(true);
    await store.erase(db, keysFor('uidA'));

    expect(await store.remains(db, keysFor('uidA'))).toBe(false);
    expect((await savedVoiceprints()).samples).toEqual(['hh_uidAb_mom']);
  });

  it("erases the guest's search entries and a household the guest was made owner of", async () => {
    const guestDocs = {
      'vectors/v_mom': { text: 'Voice profile: hh_uidA_mom', metadata: { userId: 'hh_uidA_mom' } },
      'memory_vectors/m_mom': { metadata: { userId: 'hh_uidA_mom' } },
      'voice_households/household_uidA': {
        ownerId: 'hh_uidA_mom',
        members: [{ userId: 'hh_uidA_mom', displayName: 'Mom' }],
      },
    };
    const others = {
      'vectors/v_other': { metadata: { userId: 'hh_uidA2_mom' } },
      'vectors/v_plain': { metadata: { userId: 'uidB' } },
      'voice_households/household_uidB': { ownerId: 'hh_uidB_mom' },
      'voice_households/household_uidC': { ownerId: 'uidC' },
    };
    const all = Object.entries({ ...guestDocs, ...others });
    await Promise.all(all.map(async ([path, data]) => db.doc(path).set(data)));

    // No voiceprint is left to lead to them, as on a retry after a failure
    expect(await store.remains(db, keysFor('uidA'))).toBe(true);
    await store.erase(db, keysFor('uidA'));

    expect(await store.remains(db, keysFor('uidA'))).toBe(false);
    const snaps = await Promise.all(all.map(async ([path]) => db.doc(path).get()));
    expect(snaps.filter((d) => d.exists).map((d) => d.ref.path)).toEqual(Object.keys(others));
  });

  it('has nothing left to erase for a person who had no guests', async () => {
    await saveVoiceprint('hh_uidB_mom');
    // A household under the person's id that someone else owns is not theirs to erase
    await db.doc('voice_households/household_uidA').set({ ownerId: 'uidB', members: [] });
    expect(await store.remains(db, keysFor('uidA'))).toBe(false);
  });
});
