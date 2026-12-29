/**
 * The transfer for an overdose said as happening now. The safety kernel's own overdose read
 * (readsAcuteOverdose) decides it, so the transfer and the reply agree on what is happening now
 * and what is past.
 *
 * @module services/human-transfer/acute-overdose
 */

import { ACUTE_OVERDOSE_TRANSFER, readsAcuteOverdose } from '../safety/crisis-patterns.js';
import type { EscalationDecision } from './types.js';

/**
 * The decision for `transcript`: an acute overdose is an immediate crisis pointed at 911 (the
 * transfer text still names 988); anything else is `decision`, unchanged.
 */
export function withAcuteOverdose(
  transcript: string,
  decision: EscalationDecision
): EscalationDecision {
  if (!readsAcuteOverdose(transcript)) return decision;
  return {
    ...decision,
    type: 'crisis_immediate',
    urgency: 'immediate',
    reason: ACUTE_OVERDOSE_TRANSFER.reason,
    confidence: 1.0,
    suggestedService: ACUTE_OVERDOSE_TRANSFER.service,
    suggestedChannel: 'direct_call',
  };
}
