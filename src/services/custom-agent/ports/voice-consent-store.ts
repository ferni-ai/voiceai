/**
 * Where spoken voice-clone consents are kept (adapters/firestore-voice-consent-store.ts).
 *
 * @module services/custom-agent/ports/voice-consent-store
 */

import type { ClaimResult, VoiceConsentRecord } from '../domain/voice-consent-record.js';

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
}
