/**
 * The VoiceConsentStore port (custom-agent/ports/voice-consent-store.ts) on Firestore: bogle_users/{uid}/voice_consents/{consentId}.
 *
 * Under the user record, not the agent, so erasing the account (a recursive delete of
 * bogle_users/{uid}) erases it too, and every write first checks the account isn't
 * erased or being erased, so a consent can't land under an account mid-erasure.
 * Server-only: firestore.rules lists no rule for this subcollection, so every client
 * read and write is denied. It holds a person's name and words, so
 * scripts/devdb/copy-user.ts never copies it into dev.
 *
 * @module services/stores/voice-consent-store
 */

import type { CollectionReference, Firestore, Transaction } from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import { safeUpdate } from '../../utils/safe-firestore.js';
import {
  claimOutcome,
  type VoiceConsentRecord,
} from '../custom-agent/domain/voice-consent-record.js';
import type { VoiceConsentStore } from '../custom-agent/ports/voice-consent-store.js';

const consents = (db: Firestore, uid: string): CollectionReference =>
  db.collection('bogle_users').doc(uid).collection('voice_consents');

/** Throws when the account is gone or being erased: nothing new is written under it. */
async function refuseErased(db: Firestore, tx: Transaction, uid: string): Promise<void> {
  if (isErasedOrErasing(await tx.get(db.collection('bogle_users').doc(uid)))) {
    throw new Error('Voice consent not written: the account is erased or being erased');
  }
}

export function firestoreVoiceConsentStore(db: Firestore): VoiceConsentStore {
  return {
    async create(uid, id, record) {
      const ref = consents(db, uid).doc(id);
      await db.runTransaction(async (tx) => {
        await refuseErased(db, tx, uid);
        // Every field is set by the use case (no undefined), and create refuses an existing id
        tx.create(ref, record);
      });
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
      const account = await db.collection('bogle_users').doc(uid).get();
      if (isErasedOrErasing(account)) {
        throw new Error('Voice consent not verified: the account is erased or being erased');
      }
      await safeUpdate(consents(db, uid).doc(id), { status: 'verified', verifiedAt, transcript });
    },
  };
}
