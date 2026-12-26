/**
 * The consent is written to Firestore with the voiceprint and read back, on the real emulator:
 * the store's in-memory cache would hide a field that was never written. Ids are invented.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// vitest.config.unit.ts's setup mocks firebase-admin; this test runs on the real emulator
vi.unmock('firebase-admin/app');
vi.unmock('firebase-admin/firestore');
import { getAdminFirestore } from '../../../utils/firebase-admin-app.js';
import {
  loadAllVoiceProfiles,
  loadVoiceProfile,
  saveVoiceProfile,
} from '../voice-profile-store.js';

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
process.env.GCLOUD_PROJECT ??= 'demo-voiceprint-consent';
const CONSENT = {
  statement: 'I agree that Ferni may keep a voiceprint of me.',
  transcript: 'i agree that ferni may keep a voiceprint of me',
  givenAt: '2026-12-26T18:00:00.000Z',
};
const at = new Date('2026-12-26T18:01:00Z');

describe.skipIf(!emulator)('a consented voiceprint in Firestore', () => {
  beforeAll(async () => {
    vi.stubEnv('VOICEPRINT_CONSENT', 'on');
    const db = getAdminFirestore();
    await db.recursiveDelete(db.collection('bogle_users'));
  });
  afterAll(() => vi.unstubAllEnvs());

  it('comes back from both readers with its consent and samples', async () => {
    const saved = {
      userId: 'user-consented',
      consent: CONSENT,
      embeddings: [
        {
          embedding: [1, 0],
          method: 'neural' as const,
          collectedAt: at,
          durationMs: 3000,
          quality: { confidence: 1 },
          context: { deviceType: 'web' },
        },
      ],
      centroid: [1, 0],
      threshold: 0.65,
      embeddingMethod: 'neural' as const,
      qualityScore: 0.9,
      verificationCount: 0,
      enrolledAt: at,
      updatedAt: at,
      metadata: { deviceTypes: ['web'], enrollmentDurationMs: 3000, sampleCount: 1 },
    };
    await saveVoiceProfile(saved);
    expect(await loadAllVoiceProfiles()).toEqual([saved]);

    // A second process has no cache: reload the store to read the one profile from Firestore
    vi.resetModules();
    const fresh = await import('../voice-profile-store.js');
    expect(fresh.loadVoiceProfile).not.toBe(loadVoiceProfile);
    expect(await fresh.loadVoiceProfile('user-consented')).toEqual(saved);
  });
});
