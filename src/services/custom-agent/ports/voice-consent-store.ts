/**
 * Where spoken voice-clone consents are kept (services/stores/voice-consent-store.ts).
 *
 * @module services/custom-agent/ports/voice-consent-store
 */

import type {
  ClaimResult,
  CloneRefusal,
  VoiceConsentRecord,
} from '../domain/voice-consent-record.js';

export interface VoiceConsentStore {
  create: (uid: string, id: string, record: VoiceConsentRecord) => Promise<void>;
  /** Claims one try in a transaction (domain claimOutcome), counting it before returning. */
  claimAttempt: (
    uid: string,
    id: string,
    agentId: string,
    now: number,
    maxAttempts: number
  ) => Promise<ClaimResult>;
  markVerified: (uid: string, id: string, verifiedAt: number, transcript: string) => Promise<void>;
  /** Why the consent doesn't let samples be recorded now (domain cloneRefusal), or null. */
  sampleRefusal: (
    uid: string,
    id: string,
    agentId: string,
    now: number
  ) => Promise<CloneRefusal | null>;
  /** Records the samples uploaded under the consent (the latest replaces any earlier). */
  attachUpload: (uid: string, id: string, uploadId: string) => Promise<void>;
  /**
   * Spends the consent on one clone, in a transaction, if domain cloneRefusal allows it for
   * these samples; returns the refusal otherwise. Spent before the provider is called, so two
   * clones sent at once can't both use it.
   */
  spendOnClone: (
    uid: string,
    id: string,
    agentId: string,
    uploadId: string,
    now: number
  ) => Promise<CloneRefusal | null>;
  /** Unspends the consent when the provider failed to clone, so it can be tried again. */
  releaseClone: (uid: string, id: string) => Promise<void>;
}
