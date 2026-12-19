/**
 * Cross-Call Persistent Voiceprint Sync (`VOICEPRINT_ROOM_ATTRIBUTION`).
 *
 * Bridges live in-call voiceprint enrollment (`rememberVoiceprint`) to Firestore's
 * `voice-profile-store` and `voice-household` so speakers enrolled on one call (e.g., Mom)
 * are automatically pre-loaded and recognized on every future call.
 *
 * @module agents/multi-agent/voiceprint-sync
 */

// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { addHouseholdMember, getHouseholdMembers } from '../../services/voice/voice-household.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { loadVoiceProfile, saveVoiceProfile } from '../../services/voice/voice-profile-store.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import type { SpeakerEmbedding } from '../../services/voice-memory-enhanced.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'VoiceprintSync' });

export interface SyncedVoiceprint {
  readonly name: string;
  readonly relationship?: string;
  readonly embedding: SpeakerEmbedding;
  readonly isOwner: boolean;
}

function memberIdFor(ownerUserId: string, name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 24) || 'guest';
  return `hh_${ownerUserId}_${slug}`;
}

/**
 * Persist an in-call enrolled voiceprint to Firestore (with in-memory fallback) and link it
 * to the owner's household so future calls recognize this person immediately.
 */
export async function persistEnrolledVoiceprint(
  ownerUserId: string | undefined,
  entry: SyncedVoiceprint
): Promise<boolean> {
  if (!ownerUserId || !entry.embedding.vector?.length) return false;
  try {
    const memberId = entry.isOwner ? ownerUserId : memberIdFor(ownerUserId, entry.name);
    const now = new Date();
    const method = entry.embedding.method === 'neural' ? 'neural' : 'dsp';
    const vector = Array.from(entry.embedding.vector);
    await saveVoiceProfile({
      userId: memberId,
      displayName: entry.name,
      centroid: vector,
      threshold: 0.65,
      embeddingMethod: method,
      qualityScore: entry.embedding.confidence,
      verificationCount: 1,
      enrolledAt: now,
      updatedAt: now,
      embeddings: [
        {
          embedding: vector,
          method,
          collectedAt: now,
          durationMs: 3000,
          quality: { confidence: entry.embedding.confidence },
        },
      ],
      metadata: {
        deviceTypes: ['live-call'],
        enrollmentDurationMs: 3000,
        sampleCount: 1,
      },
    });
    await addHouseholdMember(ownerUserId, memberId, entry.name, entry.isOwner ? 'owner' : 'adult');
    log.info({ ownerUserId, memberId, method }, 'VOICEPRINT_PERSISTED_CROSS_CALL');
    return true;
  } catch (error) {
    log.warn({ error: String(error) }, 'Failed to persist voiceprint cross-call');
    return false;
  }
}

function toSyncedEntry(
  ownerUserId: string,
  member: { userId: string; displayName: string; role: string },
  profile: {
    centroid?: number[];
    embeddingMethod?: string;
    qualityScore?: number;
    metadata?: { enrollmentDurationMs?: number };
    updatedAt?: Date;
  }
): SyncedVoiceprint | null {
  const { centroid } = profile;
  if (!centroid || centroid.length === 0) return null;
  return {
    name: member.displayName,
    isOwner: member.userId === ownerUserId || member.role === 'owner',
    embedding: {
      vector: new Float32Array(centroid),
      method: profile.embeddingMethod === 'neural' ? 'neural' : 'dsp',
      confidence: profile.qualityScore ?? 0.85,
      timestamp: profile.updatedAt ?? new Date(),
    },
  };
}

/**
 * Pre-load persisted household voiceprints at call start so previously enrolled family
 * members are recognized immediately without re-enrollment.
 */
export async function loadPersistedHouseholdGallery(
  ownerUserId: string | undefined
): Promise<SyncedVoiceprint[]> {
  if (!ownerUserId) return [];
  try {
    const members = await getHouseholdMembers(ownerUserId);
    if (members.length === 0) return [];
    const loaded: SyncedVoiceprint[] = [];
    for (const member of members) {
      // eslint-disable-next-line no-await-in-loop -- small household (<= 10 members)
      const profile = await loadVoiceProfile(member.userId).catch(() => null);
      if (!profile) continue;
      const entry = toSyncedEntry(ownerUserId, member, profile);
      if (entry) loaded.push(entry);
    }
    if (loaded.length > 0) {
      log.info({ ownerUserId, count: loaded.length }, 'VOICEPRINT_GALLERY_PRELOADED');
    }
    return loaded;
  } catch (error) {
    log.debug({ error: String(error) }, 'Skipped household voiceprint preload');
    return [];
  }
}
