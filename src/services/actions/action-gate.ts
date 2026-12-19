/**
 * UnifiedActionGate — single fail-closed policy & execution boundary for
 * side-effecting actions across Ferni.
 *
 * @module services/actions/action-gate
 */

import { randomBytes } from 'node:crypto';
import { flagOn, type Env } from '../../config/env-flag.js';
import { evaluateVoiceShield } from '../../security/voice-shield/index.js';
import type {
  createReminder as rawCreateReminder,
  ScheduledReminder,
} from '../scheduling/reminder-scheduler.js';
import { ActionGateLedger, type PendingDraft } from './action-gate-store.js';
import type {
  ActionConfirmInput,
  ActionConfirmResult,
  ActionExecutionResult,
  ActionGateOptions,
  ActionProposalRequest,
  ActionProposalResult,
} from './action-gate-types.js';
import {
  computeActionHash,
  constantTimeEqualHex,
  createEphemeralSigningSecret,
  issueConfirmationToken,
  type ConfirmationToken,
} from './action-hash.js';
import {
  ChannelBudgetTracker,
  evaluateSafetyBlocks,
  resolveActorKind,
  type ActionAuditRecord,
  type ActionDecision,
  type ActionReasonCode,
  type ActionSafetyState,
  type ActorKind,
} from './action-policy.js';
import {
  classifyActionTier,
  getTierPolicy,
  type ActionChannel,
  type ActionTier,
} from './action-tiers.js';

const DEFAULT_TOKEN_TTL_MS = 5 * 60 * 1000;

export class UnifiedActionGate {
  private readonly now: () => number;
  private readonly tokenTtlMs: number;
  private readonly signingSecret: string;
  private readonly allowFinancial: boolean;
  private readonly env: Env | undefined;
  private readonly budgets: ChannelBudgetTracker;
  private readonly ledger: ActionGateLedger;

  constructor(options: ActionGateOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.tokenTtlMs = options.tokenTtlMs ?? DEFAULT_TOKEN_TTL_MS;
    this.signingSecret = options.signingSecret ?? createEphemeralSigningSecret();
    this.allowFinancial = options.allowFinancial ?? false;
    this.env = options.env;
    this.budgets = new ChannelBudgetTracker(options.budgetLimits);
    this.ledger = new ActionGateLedger(this.now, options.onAudit);
  }

  private checkSafety(
    tier: ActionTier,
    userId: string,
    safetyState: ActionSafetyState,
    nowMs: number
  ): { actorKind: ActorKind; blockReason?: ActionReasonCode } {
    const safety = evaluateSafetyBlocks(tier, userId, safetyState);
    if (safety.blocked) {
      return {
        actorKind: safety.actorKind,
        blockReason: safety.reasonCode ?? 'BLOCKED_UNVERIFIED_SPEAKER',
      };
    }
    const shieldErr = evaluateVoiceShield({ tier, ...safetyState, nowMs, env: this.env });
    return { actorKind: safety.actorKind, blockReason: shieldErr ?? undefined };
  }

  private finishProposal(
    base: { actionId: string; tier: ActionTier; channel: ActionChannel; actionHash: string },
    decision: ActionDecision,
    reasonCode: ActionReasonCode,
    actorKind: ActorKind,
    expiresAt?: number
  ): ActionProposalResult {
    const audit = this.ledger.recordAudit({ ...base, decision, reasonCode, actorKind });
    return { allowed: decision === 'allow', decision, reasonCode, ...base, expiresAt, audit };
  }

  propose(request: ActionProposalRequest): ActionProposalResult {
    const actionId = request.actionId ?? `act_${randomBytes(8).toString('hex')}`;
    const tier = classifyActionTier(request.kind, request.channel, request.requestedTier);
    const actionHash = computeActionHash({
      userId: request.userId,
      kind: request.kind,
      tier,
      channel: request.channel,
      payload: request.payload,
    });
    const base = { actionId, tier, channel: request.channel, actionHash };
    const nowMs = this.now();
    const { actorKind, blockReason } = this.checkSafety(
      tier,
      request.userId,
      request.safety,
      nowMs
    );
    if (blockReason) return this.finishProposal(base, 'deny', blockReason, actorKind);
    if (tier === 'T3_IRREVERSIBLE_OR_FINANCIAL' && !this.allowFinancial) {
      return this.finishProposal(base, 'deny', 'BLOCKED_FINANCIAL_DISABLED', actorKind);
    }
    if (!this.budgets.canSpend(request.userId, tier, request.channel, nowMs)) {
      return this.finishProposal(base, 'deny', 'BLOCKED_RATE_LIMIT', actorKind);
    }
    if (!getTierPolicy(tier).requiresConfirmation && !request.requireConfirmation) {
      const code: ActionReasonCode =
        tier === 'T0_READ_ONLY' ? 'ALLOWED_T0_READ' : 'ALLOWED_T1_LOCAL';
      return this.finishProposal(base, 'allow', code, actorKind);
    }
    const expiresAt = nowMs + this.tokenTtlMs;
    this.ledger.saveDraft({ ...base, userId: request.userId, expiresAt });
    return this.finishProposal(
      base,
      'needs_confirmation',
      'NEEDS_CONFIRMATION',
      actorKind,
      expiresAt
    );
  }

  private denyConfirm(
    draft: Pick<PendingDraft, 'actionId' | 'tier' | 'channel'>,
    reasonCode: ActionReasonCode,
    actorKind: ActorKind,
    actionHash: string
  ): ActionConfirmResult {
    const audit = this.ledger.recordAudit({
      ...draft,
      decision: 'deny',
      reasonCode,
      actorKind,
      actionHash,
    });
    return { ok: false, reasonCode, audit };
  }

  confirm(input: ActionConfirmInput): ActionConfirmResult {
    const nowMs = this.now();
    const draft = this.ledger.getDraft(input.actionId);
    const actor = resolveActorKind(input.safety);
    if (!draft || draft.userId !== input.userId) {
      const fallback = {
        actionId: input.actionId,
        tier: 'T2_EXTERNAL_COMM_OR_WRITE' as const,
        channel: 'local' as const,
      };
      return this.denyConfirm(fallback, 'BLOCKED_DRAFT_NOT_FOUND', actor, input.actionHash);
    }
    if (nowMs >= draft.expiresAt) {
      this.ledger.deleteDraft(input.actionId);
      return this.denyConfirm(draft, 'BLOCKED_TOKEN_EXPIRED', actor, draft.actionHash);
    }
    const { actorKind, blockReason } = this.checkSafety(
      draft.tier,
      input.userId,
      input.safety,
      nowMs
    );
    if (blockReason) return this.denyConfirm(draft, blockReason, actorKind, draft.actionHash);
    if (!constantTimeEqualHex(draft.actionHash, input.actionHash)) {
      return this.denyConfirm(draft, 'BLOCKED_HASH_MISMATCH', actorKind, input.actionHash);
    }
    if (draft.tier === 'T3_IRREVERSIBLE_OR_FINANCIAL' && !this.allowFinancial) {
      return this.denyConfirm(draft, 'BLOCKED_FINANCIAL_DISABLED', actorKind, draft.actionHash);
    }
    if (getTierPolicy(draft.tier).requiresPasskey && input.method !== 'passkey') {
      return this.denyConfirm(draft, 'BLOCKED_PASSKEY_REQUIRED', actorKind, draft.actionHash);
    }
    this.ledger.deleteDraft(input.actionId);
    const token = issueConfirmationToken(
      {
        actionId: draft.actionId,
        userId: draft.userId,
        actionHash: draft.actionHash,
        method: input.method,
        issuedAt: nowMs,
        expiresAt: nowMs + this.tokenTtlMs,
      },
      this.signingSecret
    );
    const audit = this.ledger.recordAudit({
      actionId: draft.actionId,
      tier: draft.tier,
      channel: draft.channel,
      decision: 'allow',
      reasonCode: 'ALLOWED_CONFIRMED',
      actorKind,
      actionHash: draft.actionHash,
    });
    return { ok: true, reasonCode: 'ALLOWED_CONFIRMED', token, audit };
  }

  private precheckExecution(
    request: ActionProposalRequest,
    tier: ActionTier,
    liveHash: string,
    token: ConfirmationToken | undefined,
    nowMs: number
  ): { decision: ActionDecision; reasonCode: ActionReasonCode; actorKind: ActorKind } | null {
    const { actorKind, blockReason } = this.checkSafety(
      tier,
      request.userId,
      request.safety,
      nowMs
    );
    if (blockReason) return { decision: 'deny', reasonCode: blockReason, actorKind };
    if (
      request.idempotencyKey &&
      this.ledger.hasIdempotencyKey(request.userId, request.idempotencyKey)
    ) {
      return { decision: 'duplicate', reasonCode: 'DUPLICATE_IDEMPOTENCY_KEY', actorKind };
    }
    if (tier === 'T3_IRREVERSIBLE_OR_FINANCIAL' && !this.allowFinancial) {
      return { decision: 'deny', reasonCode: 'BLOCKED_FINANCIAL_DISABLED', actorKind };
    }
    const needsToken =
      getTierPolicy(tier).requiresConfirmation || request.requireConfirmation === true;
    if (needsToken) {
      const tokenErr = this.ledger.validateToken(
        tier,
        token,
        liveHash,
        request.userId,
        nowMs,
        this.signingSecret
      );
      if (tokenErr) {
        const decision: ActionDecision =
          tokenErr === 'NEEDS_CONFIRMATION' ? 'needs_confirmation' : 'deny';
        return { decision, reasonCode: tokenErr, actorKind };
      }
    }
    if (!this.budgets.consume(request.userId, tier, request.channel, nowMs)) {
      return { decision: 'deny', reasonCode: 'BLOCKED_RATE_LIMIT', actorKind };
    }
    return null;
  }

  async authorizeAndExecute<T>(
    request: ActionProposalRequest,
    token: ConfirmationToken | undefined,
    executor: () => Promise<T>
  ): Promise<ActionExecutionResult<T>> {
    const actionId = request.actionId ?? token?.actionId ?? `act_${randomBytes(8).toString('hex')}`;
    const tier = classifyActionTier(request.kind, request.channel, request.requestedTier);
    const actionHash = computeActionHash({
      userId: request.userId,
      kind: request.kind,
      tier,
      channel: request.channel,
      payload: request.payload,
    });
    const base = { actionId, tier, channel: request.channel, actionHash };
    const blocked = this.precheckExecution(request, tier, actionHash, token, this.now());
    if (blocked) {
      const audit = this.ledger.recordAudit({ ...base, ...blocked });
      return { ok: false, ...blocked, actionId, tier, actionHash, audit };
    }
    const needsToken =
      getTierPolicy(tier).requiresConfirmation || request.requireConfirmation === true;
    if (needsToken && token) this.ledger.markTokenConsumed(token.tokenId);
    if (request.idempotencyKey) {
      this.ledger.markIdempotencyKey(request.userId, request.idempotencyKey);
    }
    const value = await executor();
    const reasonCode: ActionReasonCode = needsToken
      ? 'ALLOWED_CONFIRMED'
      : tier === 'T0_READ_ONLY'
        ? 'ALLOWED_T0_READ'
        : 'ALLOWED_T1_LOCAL';
    const actorKind = resolveActorKind(request.safety);
    const audit = this.ledger.recordAudit({ ...base, decision: 'allow', reasonCode, actorKind });
    return { ok: true, decision: 'allow', reasonCode, actionId, tier, actionHash, audit, value };
  }

  getAuditRecords(): readonly ActionAuditRecord[] {
    return this.ledger.getAuditRecords();
  }
}

const defaultGateHolder: { instance: UnifiedActionGate | null } = { instance: null };

export function getUnifiedActionGate(): UnifiedActionGate {
  if (!defaultGateHolder.instance) defaultGateHolder.instance = new UnifiedActionGate();
  return defaultGateHolder.instance;
}

export function isUnifiedActionGateEnabled(env?: Env): boolean {
  return flagOn('UNIFIED_ACTION_GATE', env);
}

export interface ReminderGateOptions {
  readonly safety?: ActionSafetyState;
  readonly gate?: UnifiedActionGate;
  readonly env?: Env;
}

const DEFAULT_REMINDER_SAFETY: ActionSafetyState = {
  speakerVerified: false,
  actorKind: 'unverified',
};

const loadReminderScheduler = async () => import('../scheduling/reminder-scheduler.js');

/** Routes reminder creation through UnifiedActionGate (T1 reversible local action). */
export async function createGatedReminder(
  params: Parameters<typeof rawCreateReminder>[0],
  options?: ReminderGateOptions
): Promise<ScheduledReminder> {
  if (!isUnifiedActionGateEnabled(options?.env)) {
    const { createReminder } = await loadReminderScheduler();
    return createReminder(params);
  }
  const gate = options?.gate ?? getUnifiedActionGate();
  const result = await gate.authorizeAndExecute(
    {
      userId: params.userId,
      kind: 'create_reminder',
      channel: 'reminder',
      payload: {
        deliveryMethod: params.deliveryMethod,
        scheduledFor: params.scheduledFor.toISOString(),
      },
      safety: options?.safety ?? DEFAULT_REMINDER_SAFETY,
    },
    undefined,
    async () => {
      const { createReminder } = await loadReminderScheduler();
      return createReminder(params);
    }
  );
  if (!result.ok || !result.value) {
    throw new Error(`ActionGate blocked reminder creation (${result.reasonCode})`);
  }
  return result.value;
}

/** Routes reminder cancellation through UnifiedActionGate (T1 reversible local action). */
export async function cancelGatedReminder(
  userId: string,
  reminderId: string,
  options?: ReminderGateOptions
): Promise<boolean> {
  if (!isUnifiedActionGateEnabled(options?.env)) {
    const { cancelReminder } = await loadReminderScheduler();
    return cancelReminder(reminderId);
  }
  const gate = options?.gate ?? getUnifiedActionGate();
  const result = await gate.authorizeAndExecute(
    {
      userId,
      kind: 'cancelReminder',
      channel: 'reminder',
      payload: { reminderId },
      safety: options?.safety ?? DEFAULT_REMINDER_SAFETY,
    },
    undefined,
    async () => {
      const { cancelReminder } = await loadReminderScheduler();
      return cancelReminder(reminderId);
    }
  );
  return result.ok && Boolean(result.value);
}
