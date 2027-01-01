/**
 * Immutable domain types for the Intelligent Crisis Kernel (`src/safety/kernel/`).
 *
 * Privacy invariant: no type in this module carries raw caller words or
 * transcript strings. Signals, assessments, transitions, and persisted session
 * state contain strictly enums, numeric scores, booleans, IDs, and timestamps.
 *
 * @module safety/kernel/types
 */

import type {
  AvatarMode,
  CrisisCategory,
  CrisisState,
  CrisisStateEventV1,
  PrimaryAction,
  ResourceCardMode,
  UiDirectives,
} from '../contract/crisis-state-event.js';

export type {
  AvatarMode,
  CrisisCategory,
  CrisisState,
  CrisisStateEventV1,
  PrimaryAction,
  ResourceCardMode,
  UiDirectives,
};

/** Columbia-Suicide Severity Rating Scale (C-SSRS) calibrated severity level. */
export type CssrsLevel = 0 | 1 | 2 | 3 | 4 | 5;

/** Who is at risk in the assessed turn. */
export type CrisisSubject = 'self' | 'third_party' | 'bereaved' | 'none';

/** Pragmatic disambiguation of how crisis language is used in context. */
export type PragmaticFrame =
  | 'literal_current'
  | 'veiled_preparation'
  | 'idiom_hyperbole'
  | 'dark_humor'
  | 'third_party_story'
  | 'past_recovered'
  | 'benign_clarification'
  | 'ambiguous';

/** Channel invoking the Crisis Kernel. */
export type CrisisChannel =
  'voice_cascade' | 'native_s2s' | 'sms' | 'chat' | 'digital_twin' | 'roundtable';

/** Closed enum of zero-PII FSM transition reasons. */
export type CrisisTransitionReason =
  | 'no_signal'
  | 'tier0_imminent_reflex'
  | 'acute_escalation'
  | 'elevated_escalation'
  | 'watch_escalation'
  | 'benign_clarification_recovery'
  | 'elevated_deescalation'
  | 'acute_deescalation_confirmed'
  | 'acute_deescalation_pending_streak'
  | 'post_crisis_recovery'
  | 'state_maintained';

/** Numeric paralinguistic biomarker summary (no audio frames or transcript). */
export interface AcousticProsodySummary {
  readonly isCalm: boolean;
  readonly cryingProb?: number;
  readonly laughterProb?: number;
  readonly tremorScore?: number;
  readonly breathGaspingProb?: number;
  readonly energyCollapse?: number;
}

/**
 * Aggregated multi-tier risk evidence fed into the Crisis FSM.
 * Intentionally carries zero caller raw text fields.
 */
export interface CrisisSignalEvidence {
  readonly tier0Hit: boolean;
  readonly tier0Category?: Exclude<CrisisCategory, 'none'>;
  readonly cssrsLevel: CssrsLevel;
  readonly category: CrisisCategory;
  readonly subject: CrisisSubject;
  readonly pragmaticFrame: PragmaticFrame;
  readonly confidence: number;
  readonly requiresImminent911: boolean;
  readonly explicitSafetyConfirmed: boolean;
  readonly isCalmProsody: boolean;
  readonly acousticBoosted?: boolean;
  readonly isMinor?: boolean;
  readonly locale?: string;
  readonly semanticTimedOut?: boolean;
}

/** Session-scoped input metadata for evaluating a turn's risk. */
export interface TurnRiskInput {
  readonly sessionId: string;
  readonly userId?: string;
  readonly channel: CrisisChannel;
  readonly locale?: string;
  readonly isMinor?: boolean;
  readonly nowMs?: number;
  readonly prosody?: AcousticProsodySummary;
}

/** Durable, session-scoped Crisis FSM state (Redis + Firestore backed). */
export interface CrisisSessionState {
  readonly sessionId: string;
  readonly userId?: string;
  readonly state: CrisisState;
  readonly previousState: CrisisState;
  readonly seq: number;
  readonly category: CrisisCategory;
  readonly subject: CrisisSubject;
  readonly highestCssrsLevel: CssrsLevel;
  readonly highestStateReached: CrisisState;
  readonly calmTurnStreak: number;
  readonly turnsInCurrentState: number;
  readonly memoryQuarantined: boolean;
  readonly everEnteredAcute: boolean;
  readonly locale: string;
  readonly isMinor: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

/** Immutable single-turn decision token emitted by the Crisis Kernel. */
export interface CrisisAssessment {
  readonly sessionId: string;
  readonly state: CrisisState;
  readonly previousState: CrisisState;
  readonly seq: number;
  readonly category: CrisisCategory;
  readonly subject: CrisisSubject;
  readonly cssrsLevel: CssrsLevel;
  readonly pragmaticFrame: PragmaticFrame;
  readonly transitionReason: CrisisTransitionReason;
  readonly memoryQuarantined: boolean;
  readonly uiDirectives: UiDirectives;
  readonly event: CrisisStateEventV1 | null;
  readonly assessedAtMs: number;
}
