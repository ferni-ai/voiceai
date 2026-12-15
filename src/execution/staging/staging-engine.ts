/**
 * Anticipatory Action Staging Engine (Wave 10 PR 10.3): read-only overnight
 * staging (>= 0.75, FOCUS_HOLD-aware), ActionGate SHA-256 confirm + execute,
 * verifyPostCondition(), and 10-minute SagaUndoStack rollback.
 *
 * @module execution/staging/staging-engine
 */

import type { Env } from '../../config/env-flag.js';
import { UnifiedActionGate } from '../../services/actions/action-gate.js';
import { hashPrefix } from '../../services/actions/action-hash.js';
import type { ActionSafetyState } from '../../services/actions/action-policy.js';
import { createLogger } from '../../utils/safe-logger.js';
import { SagaUndoStack } from '../undo-stack.js';
import { InMemoryExecutionStore } from '../workflow-store.js';
import {
  DEFAULT_STAGED_CARD_TTL_MS,
  isAnticipatoryStagingEnabled,
  type ApproveCardInput,
  type ApproveCardResult,
  type FocusSuppressionContext,
  type OntologyPrediction,
  type OvernightPrepResult,
  type StagedActionCard,
  type StagedActionOption,
  type StagePredictionResult,
  type UndoCardResult,
} from './staged-action-card.js';
import {
  checkStagingEligibility,
  createStagedActionCard,
  DEFAULT_STAGING_SAFETY,
  markCardExecuted,
  StagedCardStore,
} from './staged-card-store.js';
import {
  createProviderStagingDispatcher,
  type ProviderStagingAdapters,
  type StagedOptionDispatcher,
} from './staging-executors.js';

const log = createLogger({ module: 'execution-staging-engine' });

export interface StagingEngineOptions {
  readonly gate?: UnifiedActionGate;
  readonly adapters?: ProviderStagingAdapters;
  readonly dispatcher?: StagedOptionDispatcher;
  readonly undoStack?: SagaUndoStack;
  readonly now?: () => number;
  readonly env?: Env;
}

export class AnticipatoryStagingEngine {
  private readonly gate: UnifiedActionGate;
  private readonly dispatcher: StagedOptionDispatcher;
  private readonly undoStack: SagaUndoStack;
  private readonly now: () => number;
  private readonly env?: Env;
  private readonly store = new StagedCardStore();
  private readonly undoHandlers = new Map<string, () => Promise<void>>();

  constructor(options: StagingEngineOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.env = options.env;
    this.gate =
      options.gate ??
      new UnifiedActionGate({ now: this.now, tokenTtlMs: DEFAULT_STAGED_CARD_TTL_MS });
    this.dispatcher =
      options.dispatcher ??
      createProviderStagingDispatcher({
        gate: this.gate,
        adapters: options.adapters,
        env: this.env,
      });
    this.undoStack =
      options.undoStack ??
      new SagaUndoStack(new InMemoryExecutionStore(), () => new Date(this.now()));
  }

  /**
   * Read-only overnight staging of a Moment Radar OntologyPrediction.
   * Enforces feature flag, probability >= 0.75, and FOCUS_HOLD suppression.
   * Performs 0 external writes; only registers SHA-256 ActionGate proposals.
   */
  stagePrediction(
    prediction: OntologyPrediction,
    options: { readonly safety?: ActionSafetyState; readonly focus?: FocusSuppressionContext } = {}
  ): StagePredictionResult {
    const blockedReason = checkStagingEligibility(prediction, options.focus, this.env);
    if (blockedReason) {
      log.info(
        {
          predictionId: prediction.predictionId,
          domain: prediction.domain,
          probability: prediction.probability,
          reasonCode: blockedReason,
        },
        'Skipped anticipatory action staging'
      );
      return { ok: false, reasonCode: blockedReason };
    }

    const safety: ActionSafetyState = options.safety ?? DEFAULT_STAGING_SAFETY;
    const stagedOptions: StagedActionOption[] = [];
    for (const option of prediction.options) {
      const proposal = this.dispatcher.proposeOption({ userId: prediction.userId, option, safety });
      if (proposal.decision === 'deny') {
        log.warn(
          {
            predictionId: prediction.predictionId,
            optionIndex: option.optionIndex,
            reasonCode: proposal.reasonCode,
          },
          'Staging refused because ActionGate policy denied option'
        );
        return { ok: false, reasonCode: 'POLICY_DENIED' };
      }
      stagedOptions.push({
        ...option,
        actionId: proposal.actionId,
        actionHash: proposal.actionHash,
        tier: proposal.tier,
        expiresAtMs: proposal.expiresAt,
      });
    }

    const card = createStagedActionCard(prediction, stagedOptions, this.now());
    this.store.save(card);
    log.info(
      {
        cardId: card.cardId,
        predictionId: card.predictionId,
        domain: card.domain,
        probability: card.probability,
        optionCount: stagedOptions.length,
        hashPrefix: hashPrefix(stagedOptions[0].actionHash),
      },
      'Staged anticipatory action card (read-only prep)'
    );
    return { ok: true, reasonCode: 'STAGED', card };
  }

  /** Batch read-only overnight prep across Moment Radar predictions. */
  runOvernightPrep(
    predictions: readonly OntologyPrediction[],
    options: { readonly safety?: ActionSafetyState; readonly focus?: FocusSuppressionContext } = {}
  ): OvernightPrepResult {
    const staged: StagedActionCard[] = [];
    const skippedReasons: string[] = [];
    for (const prediction of predictions) {
      const res = this.stagePrediction(prediction, options);
      if (res.ok && res.card) staged.push(res.card);
      else skippedReasons.push(res.reasonCode);
    }
    return { staged, skippedCount: skippedReasons.length, skippedReasons };
  }

  /** 1-tap/spoken confirm -> ActionGate + verifyPostCondition -> 10m undo stack. */
  async approveAndExecuteCard(input: ApproveCardInput): Promise<ApproveCardResult> {
    if (!isAnticipatoryStagingEnabled(this.env))
      return { ok: false, reasonCode: 'FEATURE_DISABLED' };
    const card = this.store.get(input.userId, input.cardId);
    if (!card) return { ok: false, reasonCode: 'CARD_NOT_FOUND' };
    if (card.status !== 'staged') return { ok: false, reasonCode: 'CARD_NOT_PENDING' };
    const nowMs = this.now();
    if (nowMs >= card.expiresAtMs) {
      this.store.save({ ...card, status: 'expired' });
      return { ok: false, reasonCode: 'CARD_EXPIRED' };
    }
    const option = card.options.find(
      (o) => o.optionIndex === (input.optionIndex ?? card.options[0]?.optionIndex ?? 1)
    );
    if (!option) return { ok: false, reasonCode: 'OPTION_NOT_FOUND' };

    const confirmed = this.gate.confirm({
      actionId: option.actionId,
      userId: input.userId,
      actionHash: input.expectedActionHash ?? option.actionHash,
      method: input.method,
      safety: input.safety,
    });
    if (!confirmed.ok || !confirmed.token) {
      log.warn(
        {
          cardId: card.cardId,
          optionIndex: option.optionIndex,
          reasonCode: confirmed.reasonCode,
          hashPrefix: hashPrefix(option.actionHash),
        },
        'Staged action card confirmation rejected by UnifiedActionGate'
      );
      return { ok: false, reasonCode: confirmed.reasonCode };
    }

    const execResult = await this.dispatcher.executeOption({
      userId: input.userId,
      option,
      token: confirmed.token,
      safety: input.safety,
    });
    if (!execResult.ok || !execResult.postCondition?.verified) {
      log.warn(
        {
          cardId: card.cardId,
          optionIndex: option.optionIndex,
          reasonCode: execResult.reasonCode,
          verified: execResult.postCondition?.verified ?? false,
        },
        'Staged action execution failed or post-condition unverified'
      );
      return {
        ok: false,
        reasonCode: execResult.reasonCode,
        verified: execResult.postCondition?.verified ?? false,
      };
    }

    const { executedCard, undoDeadlineMs } = markCardExecuted(card, option.optionIndex, nowMs);
    this.store.save(executedCard);
    if (execResult.undo) this.undoHandlers.set(card.cardId, execResult.undo);
    await this.undoStack.recordMutatingStep({
      userId: input.userId,
      runId: `stg_run_${card.cardId}`,
      traceId: `stg_tr_${option.actionId}`,
      epoch: 1,
      stepId: card.cardId,
      actionKind: option.adapter,
      resourceKey: `${option.adapter}:${option.actionId}`,
    });
    log.info(
      {
        cardId: card.cardId,
        optionIndex: option.optionIndex,
        adapter: option.adapter,
        verified: true,
      },
      'Staged action card executed, verified, and recorded for 10-minute undo'
    );
    return {
      ok: true,
      reasonCode: 'EXECUTED_VERIFIED',
      card: executedCard,
      value: execResult.value,
      verified: true,
      undoDeadlineMs,
    };
  }

  /** Rolls back an executed staged action card within its 10-minute undo window. */
  async undoExecutedCard(userId: string, cardId: string): Promise<UndoCardResult> {
    if (!isAnticipatoryStagingEnabled(this.env))
      return { ok: false, reasonCode: 'FEATURE_DISABLED' };
    const card = this.store.get(userId, cardId);
    if (!card) return { ok: false, reasonCode: 'CARD_NOT_FOUND' };
    if (card.status !== 'executed') return { ok: false, reasonCode: 'CARD_NOT_EXECUTED' };
    if (this.now() > (card.undoDeadlineMs ?? 0)) {
      log.info({ cardId, reasonCode: 'UNDO_WINDOW_EXPIRED' }, 'Staged action undo window expired');
      return { ok: false, reasonCode: 'UNDO_WINDOW_EXPIRED' };
    }
    const handler = this.undoHandlers.get(cardId);
    const undone = await this.undoStack.undoLastAction(
      userId,
      handler ? { [cardId]: async (): Promise<void> => handler() } : {}
    );
    if (!undone.ok) return { ok: false, reasonCode: undone.reasonCode };
    this.undoHandlers.delete(cardId);
    const updatedCard: StagedActionCard = { ...card, status: 'undone' };
    this.store.save(updatedCard);
    log.info({ cardId, undoId: undone.undoId }, 'Staged action card undone');
    return { ok: true, reasonCode: 'UNDONE', card: updatedCard, undoId: undone.undoId };
  }

  listPendingCards(userId: string): readonly StagedActionCard[] {
    return this.store.listPending(userId, this.now());
  }

  dismissCard(userId: string, cardId: string): boolean {
    const card = this.store.get(userId, cardId);
    if (!card || card.status !== 'staged') return false;
    this.store.save({ ...card, status: 'dismissed' });
    log.info({ cardId }, 'Staged action card dismissed');
    return true;
  }
}

let sharedStagingEngine: AnticipatoryStagingEngine | null = null;
export function getSharedStagingEngine(): AnticipatoryStagingEngine {
  if (!sharedStagingEngine) sharedStagingEngine = new AnticipatoryStagingEngine();
  return sharedStagingEngine;
}
