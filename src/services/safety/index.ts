/**
 * Safety Services Module
 *
 * > "We believe in making AI human, and the decisions we make will reflect that."
 *
 * User safety is non-negotiable. This module provides:
 * - Crisis detection in user speech
 * - Warm, human crisis responses
 * - Professional help escalation pathways
 *
 * Philosophy:
 * - Never abandon the user
 * - Validate first, resources second
 * - "I'm here, AND I want you to have more support"
 * - Conservative detection (false positives are acceptable for safety)
 *
 * @module Safety
 */

// ============================================================================
// CRISIS DETECTION
// ============================================================================

export { detectCrisis, getHighestSeverityCrisis, isCrisisActive } from './crisis-detection.js';
/** The crisis guard's scoring of the caller's words alone: quiet, no logging (heavy-moment.ts). */
export {
  CRISIS_SEVERITY,
  detectCrisis as scoreCrisisLanguage,
  IN_DANGER_NOW,
} from './crisis-guard.js';
export { probeCrisisKernelHealth } from './crisis-kernel-probe.js';
export {
  decideTurn,
  decisionFromGateAction,
  mergeSafetyReads,
  readFromDetection,
  readTurn,
  unifiedCrisisKernelEnabled,
} from './kernel/index.js';
export {
  EMERGENCY_FOR_THEM,
  getCrisisResponse,
  LATE_911_LINE,
  ES_CALL_911_FOR_THEM,
  ES_911_WILL_GUIDE,
  namesCrisisHelp,
  namesCrisisLine,
  SPANISH_911_FIRST,
  TALK_TO_988_ES,
} from './crisis-guard-replies.js';
export { SELF_HARM_911_LINE } from './crisis-script-lines.js';
// assessSafety's escalate-only phrase floor, read after the guard (crisis-coaching-floor.ts).
export { coachingFloorRead, type CoachingFloorRead } from './crisis-coaching-floor.js';
export { noteMeansInHandShadow, readsImminentLive } from './crisis-means-shadow.js';
// Whether anything on a call noted crisis risk (crisis-call-risk.ts): after-call writers skip it.
// Whether a crisis read is still out on a call: handoff arrival lines stay as today (arrival-once.ts).
// Risk noted on a call, reads in flight aside: the outreach gate holds outbound (consent-send.ts).
// Whether a call has crisis risk noted, settled reads only: crisis replies get no recalled memory.
// Note risk on a call: the reply gate's fail-closed settle (crisis-gate-failure.ts).
// A turn's finished crisis read was none or low (turnReadLow): a note that follows only a calm read.
export {
  crisisReadInFlight,
  crisisRiskNoted,
  crisisRiskThisCall,
  noteCrisisRisk,
  turnReadLow,
} from './crisis-call-risk.js';
// A crisis pattern holds the call's memory before capture (transcript-handler.ts).
export { holdOnCrisisPattern } from './crisis-pattern-hold.js';
// The one reader of a line a reply names, in every written form (crisis-line-speech.ts).
export {
  names911,
  names988,
  namesCrisisHelp,
  offersCrisisLine,
  says988,
} from './crisis-line-speech.js';
// A reply's missing crisis ending, added after what it said (crisis-grounded-screen.ts).
export { withMissingEnding } from './crisis-grounded-screen.js';
// What Ferni never dials (911, 988, N11 in any spelling), for callers outside the safety layer.
export { emergencyDialRefusal } from '../../utils/dialable-number.js';
// The quiet window after a crisis, for the dialers outside safety (CRISIS_QUIET_HOLDS_OWNER_CALLS).
export { crisisQuietNow } from './crisis-quiet-now.js';
// "A crisis lately?": crisis, none or unknown; content gates hold back unless none (#4922).
export {
  holdsContentBack,
  readRecentCrisis,
  type RecentCrisis,
  type RecentCrisisMode,
} from './recent-crisis.js';
// A turn whose crisis read the provider blocked (CRISIS_CLASSIFIER_BLOCKED_SIGNAL, turn-crisis.ts).
export { blockedReadGuidance } from './crisis-classifier-blocked.js';
// A failed crisis read on safety words: the check-in (CRISIS_TIMEOUT_CHECKIN, crisis-gate.ts), and
// its word read and question for a text (SMS_CRISIS_TIMEOUT_CHECKIN, sms-crisis-screen.ts).
export { checkin, holdsCheckinWords, SAFETY_QUESTION } from './crisis-timeout-checkin.js';
// CRISIS_GATE_TURN_READS: a pipeline read that starts after the gate's (crisis-gate-turn-reads.ts).
export { nextTurnRead } from './crisis-turn-read-arrival.js';
// CRISIS_GUIDED_LINE_FLOOR: a crisis guide's reply always names its line
export { guideLineOf, withGuidedLine, type GuideLine } from './crisis-guided-line-floor.js';
// CRISIS_LINE_OWED_AFTER_CUT: a crisis line a barge-in cut is said on the next reply.
export { forgetOwedLine, noteHeardReply, payingOwedLine } from './crisis-line-owed.js';
// A voice turn the patterns answer with the 988 script still asks it (crisis-script-imminent.ts).
export {
  resolveCrisisClassifierTimeoutMs,
  startCrisisClassifier,
  type CrisisClassifierInput,
  type StartCrisisClassifierOptions,
} from './crisis-classifier.js';
// CRISIS_GATE_TURN_READS: the turn's other reads and the line cap (agents/personas/crisis-gate-turn-reads.ts).
export {
  MAX_EARLIER_MESSAGES,
  turnVerdicts,
  verdictOutcome,
  type CrisisVerdict,
} from './crisis-classifier.js';
// CRISIS_GRADED_RESPONSE=shadow: the graded crisis response, measured first (crisis-graded-shadow.ts).
export { mainOf } from './crisis-graded-response.js';
export { noteSpokenLifeline, shadowGrade, shadowPipelineGrade } from './crisis-graded-shadow.js';
// Log-only: what each rule would do on a lone classifier imminent read (#4566).
export { logLoneImminentShadow } from './crisis-lone-imminent-shadow.js';

export type {
  CrisisDetectionResult,
  CrisisSeverity,
  CrisisSignal,
  CrisisType,
} from './crisis-detection.js';

// Whether crisis handling may touch a turn (handoff transfer aliases)
export { crisisGuidedTurn, markCrisisTurn, unmarkCrisisTurn } from './crisis-turn-mark.js';
// A caller under 18 telling of sexual harm (MINOR_ABUSE_DISCLOSURE, turn-crisis.ts, turn-handler.ts).
export {
  minorAbuseGuidance,
  minorHarmScript,
  withMinorAbuseDisclosure,
  withMinorAbuseRead,
} from './minor-abuse-disclosure.js';
export { SOFT_CRISIS_CHECK } from './crisis-agreement.js';
// Each risk noted on a call: its deferred calls are cancelled (CRISIS_DIAL_HOLD, crisis-dial-hold.ts),
// and the spoken AI notice waits out calm turns (ai-notice-wiring.ts).
export { onCrisisRiskNoted } from './crisis-call-risk.js';

// ============================================================================
// CRISIS RESPONSE
// ============================================================================

export {
  CRISIS_RESOURCES as SAFETY_CRISIS_RESOURCES,
  generateCrisisResponse,
  getCrisisResources,
  getGroundingExercise,
  getSafetyCheckQuestion,
} from './crisis-response.js';

export type {
  CrisisResource,
  CrisisResponseContent,
  CrisisResponseContext,
} from './crisis-response.js';
export { EMERGENCY_NUMBER, EMERGENCY_SERVICE } from './emergency-number.js';
export { LANDING_CRISIS_LINE, LANDING_CRISIS_REPLY } from './landing-crisis-copy.js';
export { isCareTalk, isSafetyTalk, reachesHelp } from './safety-talk.js';
export * as crisisLines from './crisis-lines.js';
// A failed safety tool's fallback words, typed as a failure (CRISIS_TOOL_TYPED_FAILURE, #4744).
export { safetyFailureWords, safetyFallback } from './crisis-tool-failure.js';
export {
  normalizeCrisisResourceArgs,
  normalizeDeEscalateAnxietyArgs,
  normalizeGroundingArgs,
  normalizeSafeResourceArgs,
  normalizeSafetyPlanArgs,
} from './crisis-tool-args.js';
// Someone hurting the caller (ABUSE_DISCLOSURE_PATTERNS, turn-crisis.ts and turn-handler.ts).
export {
  abuseCallRisk,
  abuseGuidance,
  disclosureGuidance,
  withAbuseRead,
} from './abuse-disclosure-turn.js';
export { abuseOnlyRead } from './abuse-disclosure.js';
export {
  abuseHoldNow,
  abuseHoldsOutreach,
  trackAbuseRead,
  withAbuseOnCall,
} from './abuse-outreach-hold.js';
// Whether a stored todo is a safety item by its kind, so outreach never drops or closes it (safety-item.ts).
export { isSafetyItem } from './safety-item.js';

// ============================================================================
// ESCALATION PATHWAYS
// ============================================================================

export {
  buildEscalationContext,
  determineEscalation,
  getEscalationFollowUp,
  getTherapyFinderIntro,
  getTherapyFinderTips,
} from './escalation-pathways.js';

export type {
  EscalationContext,
  EscalationDecision,
  EscalationLevel,
  ProfessionalType,
} from './escalation-pathways.js';

// ============================================================================
// UNIFIED API
// ============================================================================

import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { removeUndefined } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  detectCrisis,
  type CrisisDetectionResult,
  type CrisisSeverity,
  type CrisisSignal,
  type CrisisType,
} from './crisis-detection.js';
import { generateCrisisResponse, type CrisisResponseContent } from './crisis-response.js';
import { setReferralCountStore } from './crisis-referral-count.js';
import {
  buildEscalationContext,
  determineEscalation,
  type EscalationDecision,
} from './escalation-pathways.js';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';

const log = createLogger({ module: 'Safety' });

/** Whether a crisis is self-harm: code outside the kernel asks this, never the type name. */
export const isSelfHarm = (type: CrisisType | undefined): boolean => type === 'self_harm';

// ============================================================================
// FIRESTORE SETUP
// ============================================================================

let firestoreInstance: Firestore | null = null;
let firestoreInitAttempted = false;

function getFirestoreInstance(): Firestore | null {
  if (firestoreInstance) return firestoreInstance;
  if (firestoreInitAttempted) return null;

  firestoreInitAttempted = true;
  try {
    firestoreInstance = getAdminFirestore();
    return firestoreInstance;
  } catch (error) {
    log.warn({ error }, 'Firestore not available - crisis events will only be logged');
    return null;
  }
}

const CRISIS_EVENTS_COLLECTION = 'crisis_events';
const CRISIS_SIGNALS_COLLECTION = 'crisis_signals';

/**
 * Unified safety check result
 */
export interface SafetyCheckResult {
  /** Whether any crisis was detected */
  crisisDetected: boolean;

  /** The detection result */
  detection: CrisisDetectionResult;

  /** Generated response (if crisis detected) */
  response: CrisisResponseContent | null;

  /** Escalation decision */
  escalation: EscalationDecision;

  /** LLM context injection */
  contextInjection: string | null;

  /** Whether to interrupt normal flow */
  shouldInterrupt: boolean;
}

/**
 * Perform a complete safety check on user input.
 *
 * This is the main entry point for safety checking. It:
 * 1. Detects crisis signals
 * 2. Generates appropriate response
 * 3. Determines escalation level
 * 4. Provides LLM context injection
 *
 * @param text - User's message
 * @param context - Additional context
 * @returns Complete safety check result
 */
export function performSafetyCheck(
  text: string,
  context: {
    userId: string;
    personaId: string;
    sessionSignals?: CrisisSignal[];
    historicalSignals?: CrisisSignal[];
    isInTherapy?: boolean;
    previouslyDeclined?: boolean;
    relationshipStage?: 'new' | 'building' | 'established' | 'deep';
    userName?: string;
  }
): SafetyCheckResult {
  const {
    userId,
    personaId,
    sessionSignals = [],
    historicalSignals = [],
    isInTherapy,
    previouslyDeclined,
    relationshipStage = 'building',
    userName,
  } = context;

  // 1. Detect crisis signals
  const detection = detectCrisis(text, {
    previousSignals: sessionSignals,
  });

  // 2. Update session signals if crisis detected
  const updatedSessionSignals = detection.detected
    ? [...sessionSignals, ...detection.signals]
    : sessionSignals;

  // 3. Determine escalation level
  const escalation = determineEscalation({
    sessionSignals: updatedSessionSignals,
    historicalSignals,
    isInTherapy,
    previouslyDeclined,
    relationshipStage,
  });

  // 4. Generate response if needed
  let response: CrisisResponseContent | null = null;
  if (detection.detected && detection.primary) {
    response = generateCrisisResponse({
      signal: detection.primary,
      signals: detection.signals,
      userName,
      personaId,
      isFirstMention: sessionSignals.length === 0,
    });
  }

  // 5. Build LLM context injection
  const contextInjection = buildEscalationContext(escalation);

  // 6. Determine if we should interrupt normal flow
  const shouldInterrupt =
    detection.requiresImmediateAction ||
    escalation.level === 'emergency' ||
    escalation.level === 'urgent_referral';

  if (detection.detected) {
    log.info(
      {
        userId,
        crisisType: detection.primary?.type,
        severity: detection.primary?.severity,
        escalationLevel: escalation.level,
        shouldInterrupt,
      },
      '🛡️ Safety check completed'
    );
  }

  return {
    crisisDetected: detection.detected,
    detection,
    response,
    escalation,
    contextInjection,
    shouldInterrupt,
  };
}

/** Which reader made the gate's replace decision (crisis-gate.ts). */
export type CrisisReader = 'pattern' | 'classifier';

/**
 * One crisis_events document (CRISIS_EVENT_RECORD, agents/safety/crisis-event-record.ts):
 * ids, fixed enums and a time, never the caller's words. Kept permanently: it carries no
 * expiry field, so no TTL policy can delete it (Seth, 2026-11-13). Erased and exported with
 * the account (user-stores.ts, user-records-export.ts).
 */
export interface StoredCrisisEvent {
  userId: string;
  sessionId?: string;
  personaId?: string;
  crisisType: CrisisType;
  severity: CrisisSeverity;
  reader: CrisisReader;
  /** The script spoken names 988 or 911 */
  resourcesProvided: boolean;
  createdAt: Date;
}

/**
 * Record one crisis event. Each field is set here by name, so nothing else a caller
 * passes is stored. No alert is sent (Seth, 2026-10-25). Never throws: a failure is
 * logged with ids and an error code only.
 */
export async function recordCrisisEvent(
  event: Omit<StoredCrisisEvent, 'createdAt'>,
  firestore?: Firestore
): Promise<void> {
  const { userId, sessionId, personaId, crisisType, severity, reader, resourcesProvided } = event;
  const stored: StoredCrisisEvent = {
    userId,
    sessionId,
    personaId,
    crisisType,
    severity,
    reader,
    resourcesProvided,
    createdAt: new Date(),
  };
  const db = firestore ?? getFirestoreInstance();
  try {
    if (!db) throw Object.assign(new Error('no Firestore'), { code: 'no-firestore' });
    await db.collection(CRISIS_EVENTS_COLLECTION).add(removeUndefined(stored));
    log.info({ userId, sessionId, severity, reader }, 'Crisis event recorded');
  } catch (error) {
    // The code only, and only when it looks like one: a message can quote the caller
    const code = String((error as { code?: unknown } | null)?.code ?? '');
    const safe = /^[\w.-]{1,40}$/.test(code) ? code : 'unknown';
    log.error({ userId, sessionId, code: safe }, 'Crisis event not stored');
  }
}

/**
 * Get user's historical crisis signals for pattern analysis
 */
export async function getUserCrisisHistory(
  userId: string
): Promise<{ signals: CrisisSignal[]; totalCount: number } | null> {
  const db = getFirestoreInstance();
  if (!db) return null;

  try {
    const doc = await db.collection(CRISIS_SIGNALS_COLLECTION).doc(userId).get();

    if (!doc.exists) {
      return { signals: [], totalCount: 0 };
    }

    const data = doc.data();
    return {
      signals: data?.signals || [],
      totalCount: data?.totalSignalCount || 0,
    };
  } catch (error) {
    log.error({ error, userId }, 'Failed to get user crisis history');
    return null;
  }
}

// ============================================================================
// DEFAULT EXPORT
// ============================================================================

export { recordSpokenReplyAudit } from './domain/relational-audit.js';
export { countTextReferral, countVoiceReferral } from './crisis-referral-count.js';

// CRISIS_REFERRAL_COUNT: one tally document per month, counters only (crisis-referral-count.ts).
setReferralCountStore({
  async add(month, fields) {
    const db = getFirestoreInstance();
    if (!db) throw new Error('Firestore unavailable');
    const inc = Object.fromEntries(fields.map((f) => [f, FieldValue.increment(1)]));
    await db
      .collection('crisis_referral_counts')
      .doc(month)
      .set(removeUndefined({ ...inc, updatedAt: new Date() }), { merge: true });
  },
});

export default {
  performSafetyCheck,
  recordCrisisEvent,
  getUserCrisisHistory,
  detectCrisis,
  generateCrisisResponse,
  determineEscalation,
};
