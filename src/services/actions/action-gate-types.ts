/**
 * Public request/result/option types for UnifiedActionGate.
 *
 * @module services/actions/action-gate-types
 */

import type { Env } from '../../config/env-flag.js';
import type { ConfirmationMethod, ConfirmationToken } from './action-hash.js';
import type {
  ActionAuditRecord,
  ActionDecision,
  ActionReasonCode,
  ActionSafetyState,
  ChannelBudgetLimit,
} from './action-policy.js';
import type { ActionChannel, ActionTier } from './action-tiers.js';

export interface ActionProposalRequest {
  readonly actionId?: string;
  readonly userId: string;
  readonly kind: string;
  readonly channel: ActionChannel;
  readonly requestedTier?: ActionTier;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly safety: ActionSafetyState;
  readonly idempotencyKey?: string;
  readonly requireConfirmation?: boolean;
}

export interface ActionProposalResult {
  readonly allowed: boolean;
  readonly decision: ActionDecision;
  readonly reasonCode: ActionReasonCode;
  readonly actionId: string;
  readonly tier: ActionTier;
  readonly actionHash: string;
  readonly expiresAt?: number;
  readonly audit: ActionAuditRecord;
}

export interface ActionConfirmInput {
  readonly actionId: string;
  readonly userId: string;
  readonly actionHash: string;
  readonly method: ConfirmationMethod;
  readonly safety: ActionSafetyState;
}

export interface ActionConfirmResult {
  readonly ok: boolean;
  readonly reasonCode: ActionReasonCode;
  readonly token?: ConfirmationToken;
  readonly audit: ActionAuditRecord;
}

export interface ActionExecutionResult<T> {
  readonly ok: boolean;
  readonly decision: ActionDecision;
  readonly reasonCode: ActionReasonCode;
  readonly actionId: string;
  readonly tier: ActionTier;
  readonly actionHash: string;
  readonly audit: ActionAuditRecord;
  readonly value?: T;
}

export interface ActionGateOptions {
  readonly now?: () => number;
  readonly tokenTtlMs?: number;
  readonly signingSecret?: string;
  readonly allowFinancial?: boolean;
  readonly budgetLimits?: Readonly<Partial<Record<ActionChannel, ChannelBudgetLimit>>>;
  readonly onAudit?: (record: ActionAuditRecord) => void;
  readonly env?: Env;
}
