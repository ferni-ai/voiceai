/**
 * On the real emulator, because the store's in-memory cache would hide both: the consent is
 * written with the voiceprint and read back, and with the flag on nothing is written for an
 * account that is erased or being erased. Ids are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// vitest.config.unit.ts's setup mocks firebase-admin; this test runs on the real emulator
vi.unmock('firebase-admin/app');
vi.unmock('firebase-admin/firestore');
import { erasingMark } from '../../../utils/erasing-mark.js';
import { getAdminFirestore } from '../../../utils/firebase-admin-app.js';
import { buildConsentStatement } from '../../custom-agent/domain/voice-consent.js';
import { exportUserRecords } from '../../platform/user-records-export.js';
import type { VoiceProfile } from '../voice-enrollment.js';
import {
  loadAllVoiceProfiles,
  loadVoiceProfile,
  saveVoiceProfile,
  updateVoiceProfileIndex,
} from '../voice-profile-store.js';

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
process.env.GCLOUD_PROJECT ??= 'demo-voiceprint-consent';
const at = new Date('2026-12-26T18:01:00Z');
const statement = buildConsentStatement({
  subjectName: 'Sam',
  creatorName: null,
  purpose: 'voiceprint',
  spokenDate: 'December 26, 2026',
  random: () => 0,
});
const CONSENT = { statement, transcript: statement.text, verifiedAt: at.getTime() };

const voiceprint = (userId: string): VoiceProfile => ({
  userId,
  consent: CONSENT,
  embeddings: [
    {
      embedding: [1, 0],
      method: 'neural',
      collectedAt: at,
      durationMs: 3000,
      quality: { confidence: 1 },
      context: { deviceType: 'web' },
    },
  ],
  centroid: [1, 0],
  threshold: 0.65,
  embeddingMethod: 'neural',
  qualityScore: 0.9,
  verificationCount: 0,
  enrolledAt: at,
  updatedAt: at,
  metadata: { deviceTypes: ['web'], enrollmentDurationMs: 3000, sampleCount: 1 },
});

const person = (userId: string) => getAdminFirestore().collection('bogle_users').doc(userId);

/** How many documents are kept of `userId`'s voiceprint. */
async function kept(userId: string) {
  const index = await getAdminFirestore().collection('voice_profile_index').doc(userId).get();
  const profiles = await person(userId).collection('voice_profile').get();
  const samples = await Promise.all(
    (await person(userId).collection('voice_profile').listDocuments()).map(async (p) =>
      p.collection('samples').get()
    )
  );
  return {
    profile: profiles.size,
    samples: samples.reduce((n, q) => n + q.size, 0),
    index: index.exists ? 1 : 0,
  };
}

describe.skipIf(!emulator)('a consented voiceprint in Firestore', () => {
  beforeEach(async () => {
    vi.stubEnv('VOICEPRINT_CONSENT', 'on');
    const db = getAdminFirestore();
    await db.recursiveDelete(db.collection('bogle_users'));
    await db.recursiveDelete(db.collection('voice_profile_index'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('comes back from both readers with its consent and samples', async () => {
    const saved = voiceprint('user-consented');
    await person('user-consented').set({ name: 'Sam' });
    await saveVoiceProfile(saved);
    await updateVoiceProfileIndex(saved);
    expect(await kept('user-consented')).toEqual({ profile: 1, samples: 1, index: 1 });
    expect(await loadAllVoiceProfiles()).toEqual([saved]);

    // A second process has no cache: reload the store to read the one profile from Firestore
    vi.resetModules();
    const fresh = await import('../voice-profile-store.js');
    expect(fresh.loadVoiceProfile).not.toBe(loadVoiceProfile);
    expect(await fresh.loadVoiceProfile('user-consented')).toEqual(saved);
  });

  it('gives the person their consent in the data export, never the voiceprint', async () => {
    await person('user-exporting').set({ name: 'Sam' });
    const profile = voiceprint('user-exporting');
    const secret = [0.71717, 0.31313];
    const embeddings = profile.embeddings.map((e) => ({ ...e, embedding: secret }));
    await saveVoiceProfile({ ...profile, embeddings, centroid: secret });
    const exported = await exportUserRecords('user-exporting');
    expect(exported['bogle_users/{uid}/voice_profile']).toEqual([
      { id: 'profile', consent: CONSENT },
    ]);
    expect(JSON.stringify(exported)).not.toMatch(/0\.71717|0\.31313|centroid|embedding/);
  });

  it.each([
    ['erased', null],
    ['being erased', { name: 'Sam', ...erasingMark(at) }],
  ])('is not kept for an account that is %s, not even in memory', async (_, record) => {
    if (record) await person('user-gone').set(record);
    await expect(saveVoiceProfile(voiceprint('user-gone'))).rejects.toThrow('account is erased');
    await updateVoiceProfileIndex(voiceprint('user-gone'));
    expect(await kept('user-gone')).toEqual({ profile: 0, samples: 0, index: 0 });
    expect(await loadVoiceProfile('user-gone')).toBeNull();
  });

  it('adds no sample when the erasure starts just after the profile is written', async () => {
    await person('user-leaving').set({ name: 'Sam' });
    const db = getAdminFirestore();
    const run = db.runTransaction.bind(db);
    vi.spyOn(db, 'runTransaction').mockImplementationOnce(async (update) => {
      const result = await run(update);
      await person('user-leaving').set(erasingMark(at), { merge: true });
      return result;
    });
    await expect(saveVoiceProfile(voiceprint('user-leaving'))).rejects.toThrow('account is erased');
    // The erasure, which marked the record first, deletes the profile itself
    expect(await kept('user-leaving')).toEqual({ profile: 1, samples: 0, index: 0 });
  });

  it('is written as before for a person with no record while the flag is off', async () => {
    vi.stubEnv('VOICEPRINT_CONSENT', 'off');
    await saveVoiceProfile(voiceprint('user-flag-off'));
    await updateVoiceProfileIndex(voiceprint('user-flag-off'));
    expect(await kept('user-flag-off')).toEqual({ profile: 1, samples: 1, index: 1 });
  });
});
