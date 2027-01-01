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
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import {
  claimOutcome,
  cloneRefusal,
  sampleRefusal,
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

/** Updates one consent in a transaction with that check, so an erasure can't land between. */
async function updateUnlessErased(
  db: Firestore,
  uid: string,
  id: string,
  data: Partial<VoiceConsentRecord>
): Promise<void> {
  const ref = consents(db, uid).doc(id);
  await db.runTransaction(async (tx) => {
    await refuseErased(db, tx, uid);
    tx.update(ref, cleanForFirestore(data));
  });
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

    async markVerified(uid, id, verifiedAt, transcript, speakerPrint) {
      await updateUnlessErased(db, uid, id, {
        status: 'verified',
        verifiedAt,
        transcript,
        speakerPrint,
      });
    },

    async sampleRefusal(uid, id, agentId, now, samplePrints) {
      const snap = await consents(db, uid).doc(id).get();
      const record = snap.exists ? (snap.data() as VoiceConsentRecord) : null;
      return sampleRefusal(record, agentId, now, samplePrints);
    },

    async attachUpload(uid, id, uploadId) {
      await updateUnlessErased(db, uid, id, { uploadId });
    },

    async spendOnClone(uid, id, agentId, uploadId, now) {
      const ref = consents(db, uid).doc(id);
      return db.runTransaction(async (tx) => {
        await refuseErased(db, tx, uid);
        const snap = await tx.get(ref);
        const record = snap.exists ? (snap.data() as VoiceConsentRecord) : null;
        const refusal = cloneRefusal(record, agentId, now, uploadId);
        if (!refusal) tx.update(ref, { usedAt: now });
        return refusal;
      });
    },

    async releaseClone(uid, id) {
      const ref = consents(db, uid).doc(id);
      await db.runTransaction(async (tx) => {
        await refuseErased(db, tx, uid);
        if ((await tx.get(ref)).exists) tx.update(ref, cleanForFirestore({ usedAt: null }));
      });
    },

    async forgetReaderPrint(uid, id) {
      await updateUnlessErased(db, uid, id, { speakerPrint: null });
    },

    async eraseForAgent(uid, agentId) {
      const snap = await consents(db, uid).where('agentId', '==', agentId).get();
      // A consent with a purpose (a voiceprint) is the person's own, not the agent's: it stays
      const docs = snap.docs.filter(
        (doc) => !(doc.data() as VoiceConsentRecord).statement?.purpose
      );
      const batch = db.batch();
      docs.forEach((doc) => batch.delete(doc.ref));
      if (docs.length) await batch.commit();
      return docs.length;
    },
  };
}
