/**
 * A guest saved before 2026-12 (hh_<owner>_<name>) is not recognised on a later call, while a
 * household member who enrolled is. Real household, profile store and matching; only the
 * embedding model is faked, and the stores use their in-memory fallback.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const heard = vi.hoisted(() => ({ vector: [1, 0, 0] }));
vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: (): never => {
    throw new Error('no Firebase in this test');
  },
}));
vi.mock('../../voice-memory-enhanced.js', () => ({
  extractSpeakerEmbedding: async () => ({
    vector: new Float32Array(heard.vector),
    method: 'neural',
    confidence: 0.95,
    timestamp: new Date(),
  }),
}));

import { isGuestVoiceprintId } from '../guest-voiceprint-ids.js';
import { addHouseholdMember, identifyHouseholdSpeaker } from '../voice-household.js';
import { saveVoiceProfile } from '../voice-profile-store.js';

const OWNER = 'uid-old-guests';
const at = new Date('2026-11-01T12:00:00Z');

async function saved(userId: string, name: string, vector: number[]): Promise<void> {
  await saveVoiceProfile({
    userId,
    embeddings: [
      {
        embedding: vector,
        method: 'neural',
        collectedAt: at,
        durationMs: 3000,
        quality: { confidence: 0.95 },
      },
    ],
    centroid: vector,
    threshold: 0.65,
    embeddingMethod: 'neural',
    qualityScore: 0.95,
    verificationCount: 1,
    enrolledAt: at,
    updatedAt: at,
    metadata: { deviceTypes: [], enrollmentDurationMs: 3000, sampleCount: 1 },
  });
  await addHouseholdMember(OWNER, userId, name, 'adult');
}

beforeEach(async () => {
  await saved(`hh_${OWNER}_mom`, 'Mom', [1, 0, 0]);
  await saved('uid-enrolled-member', 'Alex', [0, 1, 0]);
});

it('does not recognise a guest saved without consent, and still recognises a member', async () => {
  const audio = new Float32Array(48_000).fill(0.1);

  heard.vector = [1, 0, 0]; // Mom speaks
  const guest = await identifyHouseholdSpeaker(OWNER, audio);
  expect([guest.identified, guest.member]).toEqual([false, undefined]);

  heard.vector = [0, 1, 0]; // Alex speaks
  const member = await identifyHouseholdSpeaker(OWNER, audio);
  expect([member.identified, member.member?.displayName]).toEqual([true, 'Alex']);
});

it("does not take another owner's id for one of this owner's guests", () => {
  expect(isGuestVoiceprintId('uidA', 'hh_uidA_mom')).toBe(true);
  // uidAb's guest x, and ids that are not guests at all
  for (const id of ['hh_uidAb_x', 'hh_uidA', 'uidA', 'uidAb']) {
    expect(isGuestVoiceprintId('uidA', id), id).toBe(false);
  }
});
