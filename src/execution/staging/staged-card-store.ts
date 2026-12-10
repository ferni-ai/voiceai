/**
 * Bounded per-user in-memory store and card factory for StagedActionCards.
 *
 * @module execution/staging/staged-card-store
 */

import { randomBytes } from 'node:crypto';
import type { Env } from '../../config/env-flag.js';
import type { ActionSafetyState } from '../../services/actions/action-policy.js';
import {
  buildCardSurfaces,
  DEFAULT_STAGED_CARD_TTL_MS,
  isAnticipatoryStagingEnabled,
  isFocusHoldSuppressingStaging,
  MIN_STAGING_PROBABILITY,
  STAGED_ACTION_UNDO_WINDOW_MS,
  type FocusSuppressionContext,
  type OntologyPrediction,
  type StagedActionCard,
  type StagedActionOption,
  type StagePredictionResult,
} from './staged-action-card.js';

export const DEFAULT_STAGING_SAFETY: ActionSafetyState = {
  activeCrisis: false,
  minorHeld: false,
  speakerVerified: true,
  actorKind: 'owner',
};

const MAX_PENDING_CARDS_PER_USER = 25;

export function checkStagingEligibility(
  prediction: OntologyPrediction,
  focus: FocusSuppressionContext | undefined,
  env: Env | undefined
): StagePredictionResult['reasonCode'] | null {
  if (!isAnticipatoryStagingEnabled(env)) return 'FEATURE_DISABLED';
  if (
    !Number.isFinite(prediction.probability) ||
    prediction.probability < MIN_STAGING_PROBABILITY
  ) {
    return 'PROBABILITY_BELOW_THRESHOLD';
  }
  if (isFocusHoldSuppressingStaging(focus, env)) return 'SUPPRESSED_BY_FOCUS_HOLD';
  if (prediction.options.length === 0) return 'NO_OPTIONS';
  return null;
}

export function createStagedActionCard(
  prediction: OntologyPrediction,
  stagedOptions: readonly StagedActionOption[],
  nowMs: number
): StagedActionCard {
  const cardId = `stg_${randomBytes(6).toString('hex')}`;
  const surfaces = buildCardSurfaces({
    cardId,
    domain: prediction.domain,
    summaryLabel: prediction.summaryLabel,
    voiceSummary: prediction.voiceSummary,
    options: stagedOptions,
  });
  return {
    cardId,
    predictionId: prediction.predictionId,
    userId: prediction.userId,
    domain: prediction.domain,
    probability: prediction.probability,
    status: 'staged',
    summaryLabel: prediction.summaryLabel,
    ...surfaces,
    options: stagedOptions,
    createdAtMs: nowMs,
    expiresAtMs: prediction.expiresAtMs ?? nowMs + DEFAULT_STAGED_CARD_TTL_MS,
  };
}

export function markCardExecuted(
  card: StagedActionCard,
  optionIndex: number,
  nowMs: number
): { readonly executedCard: StagedActionCard; readonly undoDeadlineMs: number } {
  const undoDeadlineMs = nowMs + STAGED_ACTION_UNDO_WINDOW_MS;
  return {
    undoDeadlineMs,
    executedCard: {
      ...card,
      status: 'executed',
      executedAtMs: nowMs,
      selectedOptionIndex: optionIndex,
      undoDeadlineMs,
      verifiedPostCondition: true,
    },
  };
}

/** Bounded per-user in-memory store for staged action cards. */
export class StagedCardStore {
  private readonly cardsByUser = new Map<string, Map<string, StagedActionCard>>();

  save(card: StagedActionCard): void {
    let userCards = this.cardsByUser.get(card.userId);
    if (!userCards) {
      userCards = new Map();
      this.cardsByUser.set(card.userId, userCards);
    }
    if (!userCards.has(card.cardId) && userCards.size >= MAX_PENDING_CARDS_PER_USER) {
      const oldestKey = userCards.keys().next().value;
      if (oldestKey) userCards.delete(oldestKey);
    }
    userCards.set(card.cardId, card);
  }

  get(userId: string, cardId: string): StagedActionCard | undefined {
    return this.cardsByUser.get(userId)?.get(cardId);
  }

  listPending(userId: string, nowMs: number): readonly StagedActionCard[] {
    const userCards = this.cardsByUser.get(userId);
    if (!userCards) return [];
    return [...userCards.values()].filter((c) => c.status === 'staged' && nowMs < c.expiresAtMs);
  }
}
