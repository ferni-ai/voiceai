/**
 * UnifiedActionGate — single fail-closed policy & execution boundary for
 * side-effecting actions across Ferni.
 *
 * @module services/actions/action-gate
 */

import { randomBytes } from 'node:crypto';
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
  private readonly budgets: ChannelBudgetTracker;
  private readonly ledger: ActionGateLedger;

  constructor(options: ActionGateOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.tokenTtlMs = options.tokenTtlMs ?? DEFAULT_TOKEN_TTL_MS;
    this.signingSecret = options.signingSecret ?? createEphemeralSigningSecret();
    this.allowFinancial = options.allowFinancial ?? false;
    this.budgets = new ChannelBudgetTracker(options.budgetLimits);
    this.ledger = new ActionGateLedger(this.now, options.onAudit);
  }

  private finishProposal(
    base: { actionId: string; tier: ActionTier; channel: ActionChannel; actionHash: string },
    decision: ActionDecision,
    reasonCode: ActionReasonCode,
    actorKind: ActorKind,
    expiresAt?: number
  ): ActionProposalResult {
    const audit = this.ledger.recordAudit({ ...base, decision, reasonCode, actorKind });
    return {
      allowed: decision === 'allow',
      decision,
      reasonCode,
      ...base,
      expiresAt,
      audit,
    };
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
    const safety = evaluateSafetyBlocks(tier, request.userId, request.safety);
    if (safety.blocked) {
      const code = safety.reasonCode ?? 'BLOCKED_UNVERIFIED_SPEAKER';
      return this.finishProposal(base, 'deny', code, safety.actorKind);
    }
    if (tier === 'T3_IRREVERSIBLE_OR_FINANCIAL' && !this.allowFinancial) {
      return this.finishProposal(base, 'deny', 'BLOCKED_FINANCIAL_DISABLED', safety.actorKind);
    }
    const nowMs = this.now();
    if (!this.budgets.canSpend(request.userId, tier, request.channel, nowMs)) {
      return this.finishProposal(base, 'deny', 'BLOCKED_RATE_LIMIT', safety.actorKind);
    }
    if (!getTierPolicy(tier).requiresConfirmation && !request.requireConfirmation) {
      const code: ActionReasonCode =
        tier === 'T0_READ_ONLY' ? 'ALLOWED_T0_READ' : 'ALLOWED_T1_LOCAL';
      return this.finishProposal(base, 'allow', code, safety.actorKind);
    }
    const expiresAt = nowMs + this.tokenTtlMs;
    this.ledger.saveDraft({ ...base, userId: request.userId, expiresAt });
    return this.finishProposal(
      base,
      'needs_confirmation',
      'NEEDS_CONFIRMATION',
      safety.actorKind,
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
    const safety = evaluateSafetyBlocks(draft.tier, input.userId, input.safety);
    if (safety.blocked) {
      const code = safety.reasonCode ?? 'BLOCKED_UNVERIFIED_SPEAKER';
      return this.denyConfirm(draft, code, safety.actorKind, draft.actionHash);
    }
    if (!constantTimeEqualHex(draft.actionHash, input.actionHash)) {
      return this.denyConfirm(draft, 'BLOCKED_HASH_MISMATCH', safety.actorKind, input.actionHash);
    }
    if (draft.tier === 'T3_IRREVERSIBLE_OR_FINANCIAL' && !this.allowFinancial) {
      return this.denyConfirm(
        draft,
        'BLOCKED_FINANCIAL_DISABLED',
        safety.actorKind,
        draft.actionHash
      );
    }
    if (getTierPolicy(draft.tier).requiresPasskey && input.method !== 'passkey') {
      return this.denyConfirm(
        draft,
        'BLOCKED_PASSKEY_REQUIRED',
        safety.actorKind,
        draft.actionHash
      );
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
      actorKind: safety.actorKind,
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
    const safety = evaluateSafetyBlocks(tier, request.userId, request.safety);
    if (safety.blocked) {
      const code = safety.reasonCode ?? 'BLOCKED_UNVERIFIED_SPEAKER';
      return { decision: 'deny', reasonCode: code, actorKind: safety.actorKind };
    }
    if (
      request.idempotencyKey &&
      this.ledger.hasIdempotencyKey(request.userId, request.idempotencyKey)
    ) {
      return {
        decision: 'duplicate',
        reasonCode: 'DUPLICATE_IDEMPOTENCY_KEY',
        actorKind: safety.actorKind,
      };
    }
    if (tier === 'T3_IRREVERSIBLE_OR_FINANCIAL' && !this.allowFinancial) {
      return {
        decision: 'deny',
        reasonCode: 'BLOCKED_FINANCIAL_DISABLED',
        actorKind: safety.actorKind,
      };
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
        return { decision, reasonCode: tokenErr, actorKind: safety.actorKind };
      }
    }
    if (!this.budgets.consume(request.userId, tier, request.channel, nowMs)) {
      return { decision: 'deny', reasonCode: 'BLOCKED_RATE_LIMIT', actorKind: safety.actorKind };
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
