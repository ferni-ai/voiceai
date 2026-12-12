/**
 * The VoiceConsentStore on Firestore: bogle_users/{uid}/voice_consents/{consentId}.
 *
 * Under the user record, not the agent, so erasing the account (a recursive delete of
 * bogle_users/{uid}) erases it too. Server-only: firestore.rules lists no rule for this
 * subcollection, so every client read and write is denied. It holds a person's name and
 * words, so scripts/devdb/copy-user.ts never copies it into dev.
 *
 * @module services/custom-agent/adapters/firestore-voice-consent-store
 */

import type { CollectionReference, Firestore } from '@google-cloud/firestore';
import { claimOutcome, type VoiceConsentRecord } from '../domain/voice-consent-record.js';
import type { VoiceConsentStore } from '../ports/voice-consent-store.js';

const consents = (db: Firestore, uid: string): CollectionReference =>
  db.collection('bogle_users').doc(uid).collection('voice_consents');

export function firestoreVoiceConsentStore(db: Firestore): VoiceConsentStore {
  return {
    async create(uid, id, record) {
      await consents(db, uid).doc(id).create(record);
    },

    async claimAttempt(uid, id, agentId, now, maxAttempts) {
      const ref = consents(db, uid).doc(id);
      return db.runTransaction(async (tx) => {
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
      await consents(db, uid).doc(id).update({ status: 'verified', verifiedAt, transcript });
    },
  };
}
