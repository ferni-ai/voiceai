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

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
process.env.GCLOUD_PROJECT ??= 'demo-guest-voiceprints';
const LABEL = 'guests hh_{uid}_*';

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
  const store = KEYED_STORES.find((s) => s.label === LABEL);
  if (!store) throw new Error(`no keyed store ${LABEL}`);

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
    expect(await store.remains(db, keysFor('uidA'))).toBe(false);
  });
});
