/**
 * Anticipatory Action Staging Card types, thresholds, Focus hold gating,
 * and Activity / push / 1-sentence voice surface projections.
 *
 * @module execution/staging/staged-action-card
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { ConfirmationMethod } from '../../services/actions/action-hash.js';
import type { ActionSafetyState } from '../../services/actions/action-policy.js';
import type { ActionChannel, ActionTier } from '../../services/actions/action-tiers.js';
import { focusFromDoc, focusHold } from '../../services/messaging/focus.js';

/** Minimum Moment Radar OntologyPrediction probability required to stage a card. */
export const MIN_STAGING_PROBABILITY = 0.75;

/** Undo window (10 minutes) for executed staged action cards. */
export const STAGED_ACTION_UNDO_WINDOW_MS = 10 * 60 * 1000;

/** Default lifetime (12 hours) for an overnight-staged card awaiting user approval. */
export const DEFAULT_STAGED_CARD_TTL_MS = 12 * 60 * 60 * 1000;

export type StagedActionDomain = 'calendar' | 'email' | 'reminder' | 'task';

type StagedActionAdapterKind =
  | 'google_calendar'
  | 'gmail_send'
  | 'outlook_calendar'
  | 'reminder_push'
  | 'reminder_sms'
  | 'alex_task_edit'
  | 'alex_task_reschedule'
  | 'alex_task_delete';

type StagedCardStatus = 'staged' | 'executed' | 'undone' | 'dismissed' | 'expired';

export interface StagedActionOptionInput {
  readonly optionIndex: number;
  readonly label: string;
  readonly adapter: StagedActionAdapterKind;
  readonly kind?: string;
  readonly channel?: ActionChannel;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly requestedTier?: ActionTier;
  readonly idempotencyKey?: string;
}

export interface StagedActionOption extends StagedActionOptionInput {
  readonly actionId: string;
  readonly actionHash: string;
  readonly tier: ActionTier;
  readonly expiresAtMs?: number;
}

/** Moment Radar prediction consumed during read-only overnight prep. */
export interface OntologyPrediction {
  readonly predictionId: string;
  readonly userId: string;
  readonly domain: StagedActionDomain;
  readonly probability: number;
  readonly summaryLabel: string;
  readonly voiceSummary: string;
  readonly options: readonly StagedActionOptionInput[];
  readonly expiresAtMs?: number;
}

export interface ActivityCardSurface {
  readonly cardId: string;
  readonly title: string;
  readonly domain: StagedActionDomain;
  readonly optionLabels: readonly string[];
  readonly undoWindowMinutes: number;
}

export interface PushSummarySurface {
  readonly cardId: string;
  readonly headline: string;
  readonly actionHint: string;
}

export interface StagedActionCard {
  readonly cardId: string;
  readonly predictionId: string;
  readonly userId: string;
  readonly domain: StagedActionDomain;
  readonly probability: number;
  readonly status: StagedCardStatus;
  readonly summaryLabel: string;
  /** Strictly single-sentence spoken summary for voice surfacing. */
  readonly voiceSummary: string;
  readonly activityCard: ActivityCardSurface;
  readonly pushPreview: PushSummarySurface;
  readonly options: readonly StagedActionOption[];
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly executedAtMs?: number;
  readonly selectedOptionIndex?: number;
  readonly undoDeadlineMs?: number;
  readonly verifiedPostCondition?: boolean;
}

export interface FocusSuppressionContext {
  readonly held?: boolean;
  readonly focusDoc?: Record<string, unknown> | null;
  readonly nowMs?: number;
}

export interface StagePredictionResult {
  readonly ok: boolean;
  readonly reasonCode:
    | 'STAGED'
    | 'FEATURE_DISABLED'
    | 'PROBABILITY_BELOW_THRESHOLD'
    | 'SUPPRESSED_BY_FOCUS_HOLD'
    | 'NO_OPTIONS'
    | 'POLICY_DENIED';
  readonly card?: StagedActionCard;
}

export interface OvernightPrepResult {
  readonly staged: readonly StagedActionCard[];
  readonly skippedCount: number;
  readonly skippedReasons: readonly string[];
}

export interface ApproveCardInput {
  readonly userId: string;
  readonly cardId: string;
  readonly optionIndex?: number;
  readonly method: ConfirmationMethod;
  readonly safety: ActionSafetyState;
  readonly expectedActionHash?: string;
}

export interface ApproveCardResult {
  readonly ok: boolean;
  readonly reasonCode: string;
  readonly card?: StagedActionCard;
  readonly value?: unknown;
  readonly verified?: boolean;
  readonly undoDeadlineMs?: number;
}

export interface UndoCardResult {
  readonly ok: boolean;
  readonly reasonCode: string;
  readonly card?: StagedActionCard;
  readonly undoId?: string;
}

export function isAnticipatoryStagingEnabled(env: Env = process.env): boolean {
  return flagOn('ANTICIPATORY_ACTION_STAGING', env);
}

/**
 * Returns true when an active FOCUS_HOLD should suppress anticipatory staging.
 * Checks both explicit Focus flags and persisted FocusRecord documents.
 */
export function isFocusHoldSuppressingStaging(
  ctx?: FocusSuppressionContext,
  env: Env = process.env
): boolean {
  if (!ctx) return false;
  if (ctx.held === true) return true;
  if (ctx.focusDoc) {
    const parsed = focusFromDoc(ctx.focusDoc);
    const now = new Date(ctx.nowMs ?? Date.now());
    const active = focusHold(parsed, now);
    if (active?.held) return true;
  }
  // If FOCUS_HOLD env flag is active and caller marked held via doc without cap, fail closed.
  if (flagOn('FOCUS_HOLD', env) && ctx.focusDoc && ctx.focusDoc.held === true) {
    return true;
  }
  return false;
}

/**
 * Normalizes a voice summary to a single crisp sentence so spoken surfacing
 * stays concise and natural.
 */
function toSingleSentenceVoiceSummary(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'I staged an action for your review.';
  const match = cleaned.match(/^[^.!?]+[.!?]?/);
  const first = (match ? match[0] : cleaned).trim();
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

export function buildCardSurfaces(params: {
  readonly cardId: string;
  readonly domain: StagedActionDomain;
  readonly summaryLabel: string;
  readonly voiceSummary: string;
  readonly options: readonly StagedActionOption[];
}): {
  readonly voiceSummary: string;
  readonly activityCard: ActivityCardSurface;
  readonly pushPreview: PushSummarySurface;
} {
  const voiceSummary = toSingleSentenceVoiceSummary(params.voiceSummary);
  return {
    voiceSummary,
    activityCard: {
      cardId: params.cardId,
      title: params.summaryLabel,
      domain: params.domain,
      optionLabels: params.options.map((o) => `${o.optionIndex}. ${o.label}`),
      undoWindowMinutes: Math.round(STAGED_ACTION_UNDO_WINDOW_MS / 60_000),
    },
    pushPreview: {
      cardId: params.cardId,
      headline: params.summaryLabel,
      actionHint:
        params.options.length > 1
          ? `Tap or say "Yes, option 1-${params.options.length}"`
          : 'Tap or say "Yes" to approve',
    },
  };
}
