/**
 * Where spoken voice-clone consents are kept: bogle_users/{uid}/voice_consents/{id}.
 *
 * One document per consent the account holder started, pending until the reading
 * passes. It sits under the user record, not under the agent, so erasing the account
 * (a recursive delete of the user record) erases it too. It holds a person's name, so
 * scripts/devdb/copy-user.ts never copies it into dev.
 *
 * A try is claimed in a transaction before the audio is transcribed, so two readings
 * sent at once can't both slip under the try limit.
 *
 * @module services/custom-agent/voice-consent-store
 */

import type { CollectionReference } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';
import type { ConsentStatement } from './domain/voice-consent.js';

const COLLECTION_USERS = 'bogle_users';
const SUBCOLLECTION_CONSENTS = 'voice_consents';

export interface VoiceConsentRecord {
  agentId: string;
  /** 'self': the account holder's own voice. 'other': someone else's, for the account holder. */
  forWhom: 'self' | 'other';
  status: 'pending' | 'verified';
  statement: ConsentStatement;
  /** The account that started it, which is the account the clone may belong to. */
  creatorUid: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  verifiedAt?: number;
  /** What was heard on the passing reading: the statement, kept as the record of consent. */
  transcript?: string;
}

/** Why a try can't be claimed, or the record it was claimed on (attempts already counted). */
export type ClaimResult =
  | { ok: true; record: VoiceConsentRecord }
  | { ok: false; reason: 'not_found' | 'expired' | 'already_verified' | 'too_many_tries' };

export interface VoiceConsentStore {
  create: (uid: string, id: string, record: VoiceConsentRecord) => Promise<void>;
  claimAttempt: (
    uid: string,
    id: string,
    agentId: string,
    now: number,
    maxAttempts: number
  ) => Promise<ClaimResult>;
  markVerified: (uid: string, id: string, verifiedAt: number, transcript: string) => Promise<void>;
}

function consents(uid: string): CollectionReference {
  return getAdminFirestore()
    .collection(COLLECTION_USERS)
    .doc(uid)
    .collection(SUBCOLLECTION_CONSENTS);
}

/** The rule a claim follows, kept apart from Firestore so it is tested on its own. */
export function claimOutcome(
  record: VoiceConsentRecord | undefined,
  agentId: string,
  now: number,
  maxAttempts: number
): ClaimResult {
  // Another agent's consent is the same as none: it never says the id exists
  if (!record || record.agentId !== agentId) return { ok: false, reason: 'not_found' };
  if (record.status === 'verified') return { ok: false, reason: 'already_verified' };
  if (now >= record.expiresAt) return { ok: false, reason: 'expired' };
  if (record.attempts >= maxAttempts) return { ok: false, reason: 'too_many_tries' };
  return { ok: true, record: { ...record, attempts: record.attempts + 1 } };
}

export const firestoreVoiceConsentStore: VoiceConsentStore = {
  async create(uid, id, record) {
    await consents(uid).doc(id).create(record);
  },

  async claimAttempt(uid, id, agentId, now, maxAttempts) {
    const ref = consents(uid).doc(id);
    return getAdminFirestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const outcome = claimOutcome(
        snap.exists ? (snap.data() as VoiceConsentRecord) : undefined,
        agentId,
        now,
        maxAttempts
      );
      if (outcome.ok) tx.update(ref, { attempts: outcome.record.attempts });
      return outcome;
    });
  },

  async markVerified(uid, id, verifiedAt, transcript) {
    await consents(uid).doc(id).update({ status: 'verified', verifiedAt, transcript });
  },
};
