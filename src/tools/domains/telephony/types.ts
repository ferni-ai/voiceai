/**
 * Telephony Domain Types
 *
 * Shared types for the telephony domain, extracted to break circular dependencies.
 * This file should NOT import from other telephony domain files.
 *
 * @module tools/domains/telephony/types
 */

// ============================================================================
// CALL TYPES
// ============================================================================

/** Script template types (for script selection) */
export type CallScriptType = 'healthcare' | 'restaurant' | 'business' | 'personal';

/** Call request types */
export type CallType = 'business' | 'personal' | 'emergency';

export type CallObjective =
  | 'reschedule'
  | 'cancel'
  | 'new_appointment'
  | 'inquiry'
  | 'reservation'
  | 'check_in'
  | 'deliver_message'
  | 'general';

// ============================================================================
// CONTACT RESOLUTION
// ============================================================================

export interface ResolvedContact {
  id?: string;
  name: string;
  phone: string;
  relationship?: string; // "doctor", "mom", "restaurant"
  company?: string;
  notes?: string;
}

// ============================================================================
// CALL SCRIPT TEMPLATES
// ============================================================================

export interface CallScriptTemplate {
  type: CallScriptType;

  // Introduction
  greeting: string;
  identityDisclosure: string;

  // What Ferni says it does with the call: nothing is recorded, the details are passed on
  passAlongScript?: string;
  // Personal calls ask ("Is that okay?") and honour a no; business calls tell (owner, 2026-11-02)
  passAlongAsks?: boolean;

  // Domain-specific
  hipaaNote?: string;

  // Objectives
  objectives: Record<string, string>;

  // Guardrails
  informationToGather: string[];
  mustConfirm: string[];
  mustNotDo: string[];
}

// ============================================================================
// ON-BEHALF CALL REQUEST / OUTCOME
// ============================================================================

export interface OnBehalfCallRequest {
  // Who to call
  contactQuery: string; // "my doctor", "mom", "Olive Garden"
  resolvedContact?: ResolvedContact;

  // Purpose
  purpose: string; // "reschedule appointment to next week"
  /** The purpose as said to the requester, when it differs; only the held reply reads it. */
  requesterPurpose?: string;
  objective: CallObjective;
  callType: CallType;

  // Context from original conversation
  originalSessionId: string;
  /** The LiveKit room of that call, where its app listens; set when the dispatch knew it. */
  originalRoomName?: string;
  /** That room's LiveKit sid: a later room with the same name has another (owner-room.ts). */
  originalRoomSid?: string;
  userId: string;
  userTimezone: string;
  userName: string;
  /** The persona that was asked and places the call (CALL_AS_PERSONA, scripts/calling-persona.ts). */
  callingPersonaId?: string;
  userPreferences?: {
    preferredTimes?: string[];
    constraints?: string[];
    additionalContext?: string;
  };

  // Compliance
  recordingConsent: boolean;
  requiresHIPAA?: boolean;

  /** Set on the one retry of a missed call: the call it retries. */
  retryOf?: string;

  /** The owner explicitly asked to call now (CALL_NOW_OWNER_OVERRIDE, call-now-override.ts). */
  callNow?: boolean;
  /** The owner said yes again after hearing it's late or early where the callee is. */
  lateConfirmed?: boolean;
}

export interface CallOutcome {
  callId: string;
  /** 'unconfirmed': the call never reported in time, so how it went is unknown (call-result-watchdog.ts). */
  status: 'completed' | 'voicemail' | 'no_answer' | 'busy' | 'failed' | 'unconfirmed';

  // What happened
  objectiveAchieved: boolean;
  outcome: string;

  // Follow-ups. With CALLBACK_MEANS_ASKED on, callbackRequired is only the person's own ask
  // and retryOffered is a call to offer to try again; read both through callback-meaning.ts.
  callbackRequired?: boolean;
  retryOffered?: boolean;
  callbackTime?: string;
  actionItems?: string[];

  // Recording (if consented)
  recordingUrl?: string;
  /** The model's summary of the call; never the other person's own words. */
  transcriptSummary?: string;
  /** The person answered but the model couldn't summarise the call: nothing they said is kept. */
  summaryUnavailable?: boolean;

  /** What the person asked Ferni to pass on to the user, as the model's summary put it. */
  message?: string;

  /** status 'voicemail' only: Ferni really spoke a message (services/outreach/voicemail-outcome.ts). */
  voicemailLeft?: boolean;

  /** Nothing rang: no agent joined, so nothing was dialled (call-not-placed.ts AGENT_NOT_JOINED). */
  notPlaced?: 'agent_not_joined';

  /** A business call that settled a booking: what was agreed, never their words (ERRANDS). */
  booking?: CallBooking;
}

/** What a booking call agreed. An errand counts it booked only with a confirmation or a read-back. */
export interface CallBooking {
  /** UTC ISO time of the slot booked or offered. */
  when?: string;
  confirmation?: string;
  /** The name of the person at the place who took it. */
  contactName?: string;
  /** Ferni read the booking back and they said it was right. */
  readBack?: boolean;
  /** The place asked for a card or a deposit. Ferni never pays. */
  requiresPayment?: boolean;
}
