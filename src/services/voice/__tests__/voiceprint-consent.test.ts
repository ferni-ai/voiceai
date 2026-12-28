/**
 * VOICEPRINT_CONSENT: no voiceprint is stored without the person's recorded consent, whichever
 * path asks, and the consent is kept with the voiceprint. Runs the real store, sample refresh
 * and phone enrollment; the store's in-memory fallback stands in for Firestore.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: (): never => {
    throw new Error('no Firebase in this test');
  },
}));

import { persistEnrolledVoiceprint } from '../../../agents/multi-agent/voiceprint-sync.js';
import { buildConsentStatement } from '../../custom-agent/domain/voice-consent.js';
import { startPhoneVoiceEnrollment } from '../../identity/sponsored-identity.js';
import type { SpeakerEmbedding } from '../../voice-memory-enhanced.js';
import { updateProfile, type VoiceProfile } from '../voice-enrollment.js';
import { deleteVoiceProfile, loadVoiceProfile, saveVoiceProfile } from '../voice-profile-store.js';
import type { VoiceprintConsent } from '../voiceprint-consent.js';

const USER = 'user-voiceprint-consent';
const statement = buildConsentStatement({
  subjectName: 'Sam',
  creatorName: null,
  purpose: 'voiceprint',
  spokenDate: 'December 26, 2026',
  random: () => 0,
});
const CONSENT: VoiceprintConsent = {
  statement,
  transcript: statement.text,
  verifiedAt: Date.parse('2026-12-26T18:00:00Z'),
};

function profile(consent?: VoiceprintConsent): VoiceProfile {
  const now = new Date('2026-12-26T18:01:00Z');
  return {
    userId: USER,
    consent,
    embeddings: [
      { embedding: [1, 0], collectedAt: now, durationMs: 3000, quality: { confidence: 1 } },
    ],
    centroid: [1, 0],
    threshold: 0.65,
    embeddingMethod: 'neural',
    qualityScore: 0.9,
    verificationCount: 0,
    enrolledAt: now,
    updatedAt: now,
    metadata: { deviceTypes: [], enrollmentDurationMs: 3000, sampleCount: 1 },
  };
}

beforeEach(async () => deleteVoiceProfile(USER));
afterEach(() => vi.unstubAllEnvs());

describe('VOICEPRINT_CONSENT on', () => {
  beforeEach(() => vi.stubEnv('VOICEPRINT_CONSENT', 'on'));

  it.each([
    ['no consent', undefined],
    ['a voice-clone consent', { ...CONSENT, statement: { ...statement, purpose: undefined } }],
    ['a blank statement', { ...CONSENT, statement: { ...statement, text: ' ' } }],
    ['nothing heard', { ...CONSENT, transcript: '' }],
    ['no real time', { ...CONSENT, verifiedAt: Number.NaN }],
  ])('stores nothing with %s, not even in memory', async (_, consent) => {
    await expect(saveVoiceProfile(profile(consent))).rejects.toThrow('has not agreed');
    expect(await loadVoiceProfile(USER)).toBeNull();
  });

  it('stores a consented voiceprint, and a sample refresh keeps its consent', async () => {
    await saveVoiceProfile(profile(CONSENT));
    const stored = await loadVoiceProfile(USER);
    expect(stored?.consent).toEqual(CONSENT);

    const refreshed = await updateProfile(stored ?? profile(), profile().embeddings);
    await saveVoiceProfile(refreshed);
    expect((await loadVoiceProfile(USER))?.consent).toEqual(CONSENT);
  });

  it('reports an in-call owner voiceprint as not saved', async () => {
    const embedding = { vector: [1, 0], method: 'neural', confidence: 1 };
    const entry = {
      name: 'Sam',
      isOwner: true,
      embedding: embedding as unknown as SpeakerEmbedding,
    };
    expect(await persistEnrolledVoiceprint(USER, entry)).toBe(false);
    expect(await loadVoiceProfile(USER)).toBeNull();
  });

  it('refuses phone enrollment before it asks for a sample', async () => {
    expect(await startPhoneVoiceEnrollment('any')).toEqual({
      success: false,
      prompts: [],
      error: 'Consent needed',
    });
  });
});

it('VOICEPRINT_CONSENT off: a voiceprint is stored as before', async () => {
  vi.stubEnv('VOICEPRINT_CONSENT', 'off');
  await saveVoiceProfile(profile());
  expect((await loadVoiceProfile(USER))?.userId).toBe(USER);
});
