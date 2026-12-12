/**
 * Shared ActionGate + Executable-Contract execution helper for external
 * provider write adapters (Google Calendar, Gmail, Outlook, Reminders,
 * and Alex Chief-of-Staff task mutations).
 *
 * Every external or destructive write MUST pass through:
 *   1. Feature-flag check (fail-closed when off)
 *   2. UnifiedActionGate.authorizeAndExecute (tier, safety, SHA-256 token)
 *   3. PR 10.2 verifyPostCondition() read-after-write verification
 *   4. Compensating rollback on silent no-op / post-condition failure
 *
 * @module services/integrations/adapter-contract
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { FlagName } from '../../config/flag-manifest.js';
import { verifyPostCondition } from '../../execution/contract-verifier.js';
import type {
  DurableWorkflowRun,
  PostConditionProbeResult,
  PostConditionVerificationResult,
  StepExecutionInput,
  StepExecutionOutput,
} from '../../execution/types.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { UnifiedActionGate } from '../actions/action-gate.js';
import type { ActionProposalRequest } from '../actions/action-gate-types.js';
import { hashPrefix, type ConfirmationToken } from '../actions/action-hash.js';
import type { ActionReasonCode } from '../actions/action-policy.js';
import type { ActionTier } from '../actions/action-tiers.js';

const log = createLogger({ module: 'integration-adapter-contract' });

type ProviderWriteReasonCode =
  | ActionReasonCode
  | 'FLAG_DISABLED'
  | 'SUPPRESSED_BY_FOCUS_HOLD'
  | 'EXECUTED_VERIFIED'
  | 'POST_CONDITION_FAILED'
  | 'EXECUTION_FAILED';

export interface ProviderWriteResult<T> {
  readonly ok: boolean;
  readonly reasonCode: ProviderWriteReasonCode;
  readonly actionId?: string;
  readonly tier?: ActionTier;
  readonly actionHash?: string;
  readonly value?: T;
  readonly postCondition?: PostConditionVerificationResult;
  readonly compensated?: boolean;
  readonly undo?: () => Promise<void>;
}

export interface GatedProviderWriteParams<T> {
  readonly adapter: string;
  readonly operation: string;
  readonly requiredFlags: readonly FlagName[];
  readonly env?: Env;
  readonly gate: UnifiedActionGate;
  readonly proposal: ActionProposalRequest;
  readonly token?: ConfirmationToken;
  readonly execute: () => Promise<{
    readonly ok: boolean;
    readonly value?: T;
    readonly errorCode?: string;
  }>;
  readonly verifyPostCondition: (
    value: T | undefined,
    output: StepExecutionOutput
  ) => Promise<PostConditionProbeResult>;
  readonly compensate?: (value: T | undefined) => Promise<void>;
  readonly now?: () => Date;
}

function buildContractStepInput(
  adapter: string,
  operation: string,
  actionId: string,
  userId: string,
  nowIso: string
): StepExecutionInput {
  const run: DurableWorkflowRun = {
    runId: `adp_${actionId}`,
    userId,
    definitionId: `adapter:${adapter}`,
    definitionVersion: 1,
    personaId: 'alex-chen',
    epoch: 1,
    traceId: `tr_${actionId}`,
    status: 'running',
    currentStepIndex: 0,
    steps: [
      {
        stepId: operation,
        status: 'running',
        idempotencyKey: `${actionId}:${operation}`,
        attempts: 1,
      },
    ],
    context: {},
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return {
    run,
    step: {
      id: operation,
      name: `${adapter}.${operation}`,
      actionKind: operation,
      mutating: true,
    },
    idempotencyKey: `${actionId}:${operation}`,
    context: {},
  };
}

export async function executeGatedProviderWrite<T>(
  params: GatedProviderWriteParams<T>
): Promise<ProviderWriteResult<T>> {
  for (const flag of params.requiredFlags) {
    if (!flagOn(flag, params.env)) {
      log.info(
        { adapter: params.adapter, operation: params.operation, reasonCode: 'FLAG_DISABLED' },
        'Provider write skipped because feature flag is off'
      );
      return { ok: false, reasonCode: 'FLAG_DISABLED' };
    }
  }

  const gated = await params.gate.authorizeAndExecute(
    params.proposal,
    params.token,
    params.execute
  );
  if (!gated.ok) {
    log.warn(
      {
        adapter: params.adapter,
        operation: params.operation,
        actionId: gated.actionId,
        tier: gated.tier,
        decision: gated.decision,
        reasonCode: gated.reasonCode,
        hashPrefix: hashPrefix(gated.actionHash),
      },
      'Provider write blocked by UnifiedActionGate'
    );
    return {
      ok: false,
      reasonCode: gated.reasonCode,
      actionId: gated.actionId,
      tier: gated.tier,
      actionHash: gated.actionHash,
    };
  }

  const execOut = gated.value;
  if (!execOut?.ok) {
    log.warn(
      {
        adapter: params.adapter,
        operation: params.operation,
        actionId: gated.actionId,
        reasonCode: 'EXECUTION_FAILED',
        errorCode: execOut?.errorCode,
        hashPrefix: hashPrefix(gated.actionHash),
      },
      'Provider write execution returned failure'
    );
    return {
      ok: false,
      reasonCode: 'EXECUTION_FAILED',
      actionId: gated.actionId,
      tier: gated.tier,
      actionHash: gated.actionHash,
      value: execOut?.value,
    };
  }

  const nowIso = (params.now?.() ?? new Date()).toISOString();
  const stepInput = buildContractStepInput(
    params.adapter,
    params.operation,
    gated.actionId,
    params.proposal.userId,
    nowIso
  );
  const stepOutput: StepExecutionOutput = { ok: true };
  const postCondition = await verifyPostCondition(stepInput, stepOutput, (_in, out) =>
    params.verifyPostCondition(execOut.value, out)
  );

  if (!postCondition.verified) {
    let compensated = false;
    if (params.compensate) {
      try {
        await params.compensate(execOut.value);
        compensated = true;
      } catch {
        compensated = false;
      }
    }
    log.warn(
      {
        adapter: params.adapter,
        operation: params.operation,
        actionId: gated.actionId,
        reasonCode: 'POST_CONDITION_FAILED',
        postConditionReason: postCondition.reasonCode,
        compensated,
        hashPrefix: hashPrefix(gated.actionHash),
      },
      'Provider write failed post-condition verification'
    );
    return {
      ok: false,
      reasonCode: 'POST_CONDITION_FAILED',
      actionId: gated.actionId,
      tier: gated.tier,
      actionHash: gated.actionHash,
      value: execOut.value,
      postCondition,
      compensated,
    };
  }

  log.info(
    {
      adapter: params.adapter,
      operation: params.operation,
      actionId: gated.actionId,
      tier: gated.tier,
      reasonCode: 'EXECUTED_VERIFIED',
      verified: true,
      hashPrefix: hashPrefix(gated.actionHash),
    },
    'Provider write executed and post-condition verified'
  );
  const undoCallback =
    params.compensate && execOut.value !== undefined
      ? async (): Promise<void> => {
          await params.compensate?.(execOut.value);
        }
      : undefined;

  return {
    ok: true,
    reasonCode: 'EXECUTED_VERIFIED',
    actionId: gated.actionId,
    tier: gated.tier,
    actionHash: gated.actionHash,
    value: execOut.value,
    postCondition,
    undo: undoCallback,
  };
}
