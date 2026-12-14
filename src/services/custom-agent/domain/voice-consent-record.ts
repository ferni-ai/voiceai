/**
 * A spoken voice-clone consent as it is kept, and the rule for claiming a try at it.
 *
 * One record per consent the account holder started, pending until a reading passes.
 * A try is claimed (and counted) before the reading is transcribed, so readings sent
 * at once can't slip under the try limit.
 *
 * @module services/custom-agent/domain/voice-consent-record
 */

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
