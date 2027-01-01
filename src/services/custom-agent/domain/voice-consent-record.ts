/**
 * A spoken voice-clone consent as it is kept, and the rule for claiming a try at it.
 *
 * One record per consent the account holder started, pending until a reading passes.
 * A try is claimed (and counted) before the reading is transcribed, so readings sent
 * at once can't slip under the try limit.
 *
 * @module services/custom-agent/domain/voice-consent-record
 */

import { samplesRefusal, type SpeakerPrint, type SpeakerRefusal } from './consent-speaker.js';
import type { ConsentStatement } from './voice-consent.js';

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
  /** The reader's speaker print, kept when TWIN_CONSENT_SPEAKER_MATCH is on (consent-speaker.ts). */
  speakerPrint?: SpeakerPrint | null;
  /** The voice samples recorded under this consent (the latest upload). */
  uploadId?: string;
  /** When a voice was cloned from it: one consent makes one clone. */
  usedAt?: number | null;
}

/** Why a try can't be claimed, or the record it was claimed on (attempts already counted). */
export type ClaimResult =
  | { ok: true; record: VoiceConsentRecord }
  | { ok: false; reason: 'not_found' | 'expired' | 'already_verified' | 'too_many_tries' };

/** Whether a try may be claimed on `record` for `agentId` at `now`. */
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

/** How long after a passing reading its samples may be recorded and cloned: one sitting. */
const CONSENT_SESSION_MS = 30 * 60 * 1000;

export type CloneRefusal =
  'no_consent' | 'not_verified' | 'consent_stale' | 'consent_used' | 'wrong_sample';

/**
 * Why `record` doesn't let a voice be cloned for `agentId` at `now`, or null when it does.
 * With `uploadId` it also checks the samples are the ones recorded under this consent;
 * without it, whether samples may be recorded under it now.
 */
export function cloneRefusal(
  record: VoiceConsentRecord | null,
  agentId: string,
  now: number,
  uploadId?: string
): CloneRefusal | null {
  // Another agent's consent is the same as none
  if (!record || record.agentId !== agentId) return 'no_consent';
  // Agreeing to a voiceprint is not agreeing to a clone
  if (record.statement.purpose) return 'no_consent';
  if (record.status !== 'verified' || record.verifiedAt === undefined) return 'not_verified';
  if (typeof record.usedAt === 'number') return 'consent_used';
  if (now - record.verifiedAt > CONSENT_SESSION_MS) return 'consent_stale';
  if (uploadId !== undefined && record.uploadId !== uploadId) return 'wrong_sample';
  return null;
}

/**
 * Why samples may not be recorded under `record` now: the consent rules (cloneRefusal),
 * then, when `samples` is given (the speaker check is on), whether every voiced window of
 * the samples matches the reader. `samples` null means no print could be made, which refuses.
 */
export function sampleRefusal(
  record: VoiceConsentRecord | null,
  agentId: string,
  now: number,
  samples?: readonly SpeakerPrint[] | null
): CloneRefusal | SpeakerRefusal | null {
  const consent = cloneRefusal(record, agentId, now);
  if (consent || samples === undefined) return consent;
  return samplesRefusal(record?.speakerPrint, samples);
}
