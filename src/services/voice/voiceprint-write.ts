/**
 * Every Firestore write of a voiceprint (the profile, its samples, its index entry) goes through
 * here. With VOICEPRINT_CONSENT on, each write first reads the person's record in its own
 * transaction and is refused when their account is erased or being erased, so a call or an
 * enrollment that outlives the account can't put the voiceprint back.
 *
 * A sponsored person known only by phone has no such record, so they read as erased. They can't
 * enroll with the flag on anyway: a call has no way to record consent yet.
 *
 * @module services/voice/voiceprint-write
 */

import type { DocumentReference, Firestore } from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import { voiceprintConsentRequired } from './voiceprint-consent.js';

/** The account was erased, or is being erased: nothing was written. */
export class AccountErasedError extends Error {
  constructor() {
    super('Voiceprint not saved: the account is erased');
    this.name = 'AccountErasedError';
  }
}

interface Writer {
  set: (ref: DocumentReference, data: object) => unknown;
}

/** Commits what `write` sets, all or nothing (at most 500 documents). */
export async function writeVoiceprint(
  db: Firestore,
  userId: string,
  write: (to: Writer) => void
): Promise<void> {
  if (!voiceprintConsentRequired()) {
    const batch = db.batch();
    write(batch);
    await batch.commit();
    return;
  }
  await db.runTransaction(async (tx) => {
    const person = await tx.get(db.collection('bogle_users').doc(userId));
    if (isErasedOrErasing(person)) throw new AccountErasedError();
    write(tx);
  });
}
