/**
 * Where spoken voice-clone consents are kept (services/stores/voice-consent-store.ts).
 *
 * @module services/custom-agent/ports/voice-consent-store
 */

import type { SpeakerPrint, SpeakerRefusal } from '../domain/consent-speaker.js';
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
  /** Marks the reading passed, keeping the reader's speaker print when there is one. */
  markVerified: (
    uid: string,
    id: string,
    verifiedAt: number,
    transcript: string,
    speakerPrint?: SpeakerPrint
  ) => Promise<void>;
  /**
   * Why the consent doesn't let samples be recorded now (domain sampleRefusal), or null.
   * With `samplePrints` (one per voiced window) it also checks every window is the reader.
   */
  sampleRefusal: (
    uid: string,
    id: string,
    agentId: string,
    now: number,
    samplePrints?: readonly SpeakerPrint[] | null
  ) => Promise<CloneRefusal | SpeakerRefusal | null>;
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
  /** Drops the reader's speaker print once the clone exists: it is kept no longer than that. */
  forgetReaderPrint: (uid: string, id: string) => Promise<void>;
  /** Deletes the agent's own consents for `agentId`; voiceprint (purpose) consents are the person's and stay. */
  eraseForAgent: (uid: string, agentId: string) => Promise<number>;
}
