/**
 * Adapter bridge unifying Ferni's existing confirmation paths behind the
 * off-by-default UNIFIED_ACTION_GATE flag.
 *
 * When UNIFIED_ACTION_GATE is off (default), every bridge returns
 * `{ delegated: false }` so callers preserve legacy behavior byte-identically.
 * When on, outbound tools, ActionEngine confirmations, trust-level checks, and
 * errand side effects route through UnifiedActionGate with zero-PII audit logs.
 *
 * @module services/actions/action-gate-bridge
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { computeActionHash, hashPrefix, type ConfirmationMethod } from './action-hash.js';
import { getUnifiedActionGate, type UnifiedActionGate } from './action-gate.js';
import type { ActionReasonCode, ActionSafetyState } from './action-policy.js';
import { classifyActionTier, type ActionChannel, type ActionTier } from './action-tiers.js';

const log = createLogger({ module: 'action-gate-bridge' });

export function isUnifiedActionGateEnabled(env?: Env): boolean {
  return flagOn('UNIFIED_ACTION_GATE', env);
}

interface OutboundBridgeInput {
  readonly toolId: string;
  readonly userId: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly safety?: ActionSafetyState;
  readonly gate?: UnifiedActionGate;
  readonly env?: Env;
}

interface OutboundBridgeResult {
  readonly delegated: boolean;
  readonly refusal: string | null;
  readonly reasonCode?: ActionReasonCode;
  readonly tier?: ActionTier;
}

const TOOL_CHANNEL_MAP: Readonly<Record<string, ActionChannel>> = {
  callonbehalf: 'outbound_call',
  callandconverse: 'outbound_call',
  retrymissedcall: 'outbound_call',
  backgroundcall: 'outbound_call',
  invitefriendbycall: 'outbound_call',
  sendsupportcall: 'outbound_call',
  makephonecall: 'outbound_call',
  sendvoicemessage: 'outbound_call',
  reachout: 'sms',
  multioutreach: 'sms',
  sendbatchmessages: 'sms',
  sendtextmessage: 'sms',
  backgroundfollowup: 'email',
  sendapprovedemail: 'email',
  posttotwitter: 'social_post',
  posttolinkedin: 'social_post',
  schedulereminder: 'reminder',
  triggerwebhook: 'webhook',
  triggerautomation: 'webhook',
  controllock: 'webhook',
  createcalendarevent: 'calendar',
  updatecalendarevent: 'calendar',
  deletecalendarevent: 'calendar',
  scheduleeventnatural: 'calendar',
  sendmeetinginvite: 'calendar',
  blockrecoverytime: 'calendar',
  schedulefamilycheckin: 'outbound_call',
  calluser: 'outbound_call',
  schedulecall: 'outbound_call',
  scheduleemail: 'email',
  sendmessagenow: 'sms',
  sendimmediateoutreach: 'sms',
  schedulemessage: 'sms',
  sendwhatsapp: 'sms',
  sendtelegram: 'sms',
  senddiscord: 'sms',
  sendslack: 'sms',
  sendmessagechannel: 'sms',
};

function inferChannel(toolOrType: string): ActionChannel {
  const key = toolOrType.trim().toLowerCase();
  if (Object.hasOwn(TOOL_CHANNEL_MAP, key)) return TOOL_CHANNEL_MAP[key];
  if (key.includes('pay') || key.includes('purchase') || key.includes('order')) return 'payment';
  if (key.includes('email') || key.includes('gmail')) return 'email';
  if (key.includes('call') || key.includes('phone')) return 'outbound_call';
  if (key.includes('calendar')) return 'calendar';
  if (key.includes('reminder')) return 'reminder';
  if (key.includes('errand')) return 'errand';
  if (key.includes('webhook')) return 'webhook';
  return 'sms';
}

const REASON_MESSAGES: Readonly<Partial<Record<ActionReasonCode, string>>> = {
  BLOCKED_NO_OWNER:
    "Nothing was sent: I can only reach out to people for you once I know it's you.",
  BLOCKED_ERASING: 'Nothing was sent: your account is currently being erased.',
  BLOCKED_MINOR_HELD: 'Nothing was sent: outbound actions are held for account safety.',
  BLOCKED_ACTIVE_CRISIS:
    'Nothing was sent: outbound actions are paused while we focus on your safety.',
  BLOCKED_CALLEE_SPEAKER: 'Nothing was sent: only the account owner can authorize actions.',
  BLOCKED_UNVERIFIED_SPEAKER: 'Nothing was sent: I need to verify it is you before reaching out.',
  BLOCKED_CADV_INJECTION: 'Nothing was sent: background or concurrent audio could not be trusted.',
  BLOCKED_SASV_SPOOF:
    'Nothing was sent: voice verification detected an unverified or spoofed speaker.',
  BLOCKED_SASV_UNVERIFIED:
    'Nothing was sent: voice verification or FaceID/passkey confirmation is required.',
  BLOCKED_TAINTED_MODALITY:
    'Nothing was sent: external or tainted input cannot trigger this action directly.',
  BLOCKED_FINANCIAL_DISABLED: 'Nothing was sent: financial actions are currently disabled.',
  BLOCKED_RATE_LIMIT: 'Nothing was sent: you reached the temporary limit for this channel.',
  NEEDS_CONFIRMATION:
    'Nothing was sent: I can only call, text or email someone after the caller confirms the exact details.',
};

export function bridgeOutboundToolCheck(input: OutboundBridgeInput): OutboundBridgeResult {
  if (!isUnifiedActionGateEnabled(input.env)) {
    return { delegated: false, refusal: null };
  }
  const gate = input.gate ?? getUnifiedActionGate();
  const channel = inferChannel(input.toolId);
  const proposal = gate.propose({
    userId: input.userId,
    kind: input.toolId,
    channel,
    payload: input.args,
    safety: input.safety ?? { speakerVerified: false, actorKind: 'unverified' },
  });
  log.info(
    {
      actionId: proposal.actionId,
      tier: proposal.tier,
      channel,
      decision: proposal.decision,
      reasonCode: proposal.reasonCode,
      hashPrefix: hashPrefix(proposal.actionHash),
    },
    'Outbound tool bridged to ActionGate'
  );
  if (proposal.allowed) {
    return { delegated: true, refusal: null, reasonCode: proposal.reasonCode, tier: proposal.tier };
  }
  const refusal =
    REASON_MESSAGES[proposal.reasonCode] ??
    'Nothing was sent: this action requires verified owner confirmation.';
  return { delegated: true, refusal, reasonCode: proposal.reasonCode, tier: proposal.tier };
}

interface ConfirmedOutboundBridgeInput extends OutboundBridgeInput {
  /** True only after the live confirmation layer obtained an explicit spoken yes. */
  readonly confirmed: boolean;
  readonly confirmMethod?: ConfirmationMethod;
}

interface ConfirmedOutboundBridgeResult<T> {
  readonly delegated: boolean;
  readonly executed: boolean;
  readonly value?: T;
  readonly refusal: string | null;
  readonly reasonCode?: ActionReasonCode;
  readonly tier?: ActionTier;
}

/**
 * Full UnifiedActionGate lifecycle (`propose` -> `confirm` -> `authorizeAndExecute`)
 * for live voice tools when `UNIFIED_ACTION_GATE=on`.
 *
 * Fails closed on safety blocks (unverified/callee/crisis/erasing/minorHeld/VoiceShield),
 * T3 passkey requirements, rate limits, and unconfirmed T2 calls; allows verified owners
 * who completed live spoken confirmation to execute with signed-token audit logging.
 */
export async function bridgeConfirmedOutboundExecution<T>(
  input: ConfirmedOutboundBridgeInput,
  executor: () => Promise<T>
): Promise<ConfirmedOutboundBridgeResult<T>> {
  if (!isUnifiedActionGateEnabled(input.env)) {
    return { delegated: false, executed: false, refusal: null };
  }
  const gate = input.gate ?? getUnifiedActionGate();
  const channel = inferChannel(input.toolId);
  const safety = input.safety ?? { speakerVerified: false, actorKind: 'unverified' };
  const proposal = gate.propose({
    userId: input.userId,
    kind: input.toolId,
    channel,
    payload: input.args,
    safety,
  });

  if (proposal.decision === 'deny') {
    const refusal =
      REASON_MESSAGES[proposal.reasonCode] ??
      'Nothing was sent: this action requires verified owner confirmation.';
    return {
      delegated: true,
      executed: false,
      refusal,
      reasonCode: proposal.reasonCode,
      tier: proposal.tier,
    };
  }

  let token;
  if (proposal.decision === 'needs_confirmation') {
    if (!input.confirmed) {
      return {
        delegated: true,
        executed: false,
        refusal:
          REASON_MESSAGES.NEEDS_CONFIRMATION ??
          'Nothing was sent: this action requires verified owner confirmation.',
        reasonCode: 'NEEDS_CONFIRMATION',
        tier: proposal.tier,
      };
    }
    const confirmed = gate.confirm({
      actionId: proposal.actionId,
      userId: input.userId,
      actionHash: proposal.actionHash,
      method: input.confirmMethod ?? 'spoken_yes',
      safety,
    });
    if (!confirmed.ok) {
      const refusal =
        REASON_MESSAGES[confirmed.reasonCode] ??
        'Nothing was sent: this action requires verified owner confirmation.';
      return {
        delegated: true,
        executed: false,
        refusal,
        reasonCode: confirmed.reasonCode,
        tier: proposal.tier,
      };
    }
    token = confirmed.token;
  }

  const exec = await gate.authorizeAndExecute(
    {
      actionId: proposal.actionId,
      userId: input.userId,
      kind: input.toolId,
      channel,
      payload: input.args,
      safety,
    },
    token,
    executor
  );
  log.info(
    {
      actionId: exec.actionId,
      tier: exec.tier,
      channel,
      decision: exec.decision,
      reasonCode: exec.reasonCode,
      hashPrefix: hashPrefix(exec.actionHash),
    },
    'Outbound tool executed through ActionGate'
  );
  if (exec.ok) {
    return {
      delegated: true,
      executed: true,
      value: exec.value,
      refusal: null,
      reasonCode: exec.reasonCode,
      tier: exec.tier,
    };
  }
  const refusal =
    REASON_MESSAGES[exec.reasonCode] ??
    'Nothing was sent: this action requires verified owner confirmation.';
  return {
    delegated: true,
    executed: false,
    refusal,
    reasonCode: exec.reasonCode,
    tier: exec.tier,
  };
}

interface ActionEngineConfirmBridgeInput {
  readonly actionId: string;
  readonly userId: string;
  readonly actionType: string;
  readonly originalPayload: Readonly<Record<string, unknown>>;
  readonly modifiedPayload?: Readonly<Record<string, unknown>>;
  readonly safety?: ActionSafetyState;
  readonly env?: Env;
}

interface ActionEngineConfirmBridgeResult {
  readonly delegated: boolean;
  readonly allowed: boolean;
  readonly reasonCode?: ActionReasonCode;
  readonly error?: string;
}

/**
 * Prevents ActionEngine.confirmAction from mutating payload fields after
 * proposal (anti-TOCTOU) and checks safety hard blocks when UNIFIED_ACTION_GATE=on.
 */
export function bridgeActionEngineConfirm(
  input: ActionEngineConfirmBridgeInput
): ActionEngineConfirmBridgeResult {
  if (!isUnifiedActionGateEnabled(input.env)) {
    return { delegated: false, allowed: true };
  }
  const channel = inferChannel(input.actionType);
  const tier = classifyActionTier(input.actionType, channel);
  const originalHash = computeActionHash({
    userId: input.userId,
    kind: input.actionType,
    tier,
    channel,
    payload: input.originalPayload,
  });

  if (input.modifiedPayload) {
    const mergedPayload = { ...input.originalPayload, ...input.modifiedPayload };
    const mutatedHash = computeActionHash({
      userId: input.userId,
      kind: input.actionType,
      tier,
      channel,
      payload: mergedPayload,
    });
    if (mutatedHash !== originalHash) {
      log.warn(
        {
          actionId: input.actionId,
          tier,
          channel,
          decision: 'deny',
          reasonCode: 'BLOCKED_HASH_MISMATCH',
          hashPrefix: hashPrefix(mutatedHash),
        },
        'ActionEngine TOCTOU payload mutation blocked'
      );
      return {
        delegated: true,
        allowed: false,
        reasonCode: 'BLOCKED_HASH_MISMATCH',
        error: 'Cannot mutate action payload during confirmation; propose a new action instead.',
      };
    }
  }

  const gate = getUnifiedActionGate();
  const proposal = gate.propose({
    actionId: input.actionId,
    userId: input.userId,
    kind: input.actionType,
    channel,
    payload: input.originalPayload,
    safety: input.safety ?? { speakerVerified: true, actorKind: 'owner' },
  });
  if (proposal.decision === 'deny') {
    return {
      delegated: true,
      allowed: false,
      reasonCode: proposal.reasonCode,
      error: REASON_MESSAGES[proposal.reasonCode] ?? 'Action blocked by ActionGate policy.',
    };
  }
  return { delegated: true, allowed: true, reasonCode: proposal.reasonCode };
}

interface TrustLevelBridgeInput {
  readonly userId: string;
  readonly actionType: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly safety?: ActionSafetyState;
  readonly gate?: UnifiedActionGate;
  readonly env?: Env;
}

interface TrustLevelBridgeResult {
  readonly delegated: boolean;
  readonly requiresApproval: boolean;
  readonly blocked: boolean;
  readonly reasonCode?: ActionReasonCode;
  readonly tier?: ActionTier;
  readonly actionId?: string;
  readonly actionHash?: string;
}

/**
 * Unifies trust-level-system permission checks when UNIFIED_ACTION_GATE=on:
 * earned autonomy can never auto-bypass T2/T3 confirmation or safety hard blocks.
 */
export function bridgeTrustLevelCheck(input: TrustLevelBridgeInput): TrustLevelBridgeResult {
  if (!isUnifiedActionGateEnabled(input.env)) {
    return { delegated: false, requiresApproval: true, blocked: false };
  }
  const gate = input.gate ?? getUnifiedActionGate();
  const channel = inferChannel(input.actionType);
  const proposal = gate.propose({
    userId: input.userId,
    kind: input.actionType,
    channel,
    payload: input.payload,
    safety: input.safety ?? { speakerVerified: true, actorKind: 'owner' },
  });
  log.info(
    {
      actionId: proposal.actionId,
      tier: proposal.tier,
      channel,
      decision: proposal.decision,
      reasonCode: proposal.reasonCode,
      hashPrefix: hashPrefix(proposal.actionHash),
    },
    'Trust-level check bridged to ActionGate'
  );
  return {
    delegated: true,
    requiresApproval: proposal.decision !== 'allow',
    blocked: proposal.decision === 'deny',
    reasonCode: proposal.reasonCode,
    tier: proposal.tier,
    actionId: proposal.actionId,
    actionHash: proposal.actionHash,
  };
}
