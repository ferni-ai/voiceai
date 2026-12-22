/**
 * Pure Hexagonal Agency Tool Side-Effect Tier Grant Policy (`L3:agency`).
 *
 * Evaluates a tool's classified autonomy/risk tier (`T0_READ_ONLY` through
 * `T3_IRREVERSIBLE_OR_FINANCIAL`) against the caller's live session context before
 * side-effecting tool execution:
 * - Crisis-support / human-transfer tools and `T0_READ_ONLY` lookups are always permitted.
 * - `T2_EXTERNAL_COMM_OR_WRITE` and `T3_IRREVERSIBLE_OR_FINANCIAL` tools are fail-closed
 *   blocked whenever `crisisActive` is true, the speaker is an unverified guest, or
 *   `callerIsMinor` is true.
 * - `T1_REVERSIBLE_LOCAL` writes in the `money` domain are blocked for unverified guests.
 *
 * Pure domain module: zero I/O, zero vendor SDKs, zero flag imports.
 *
 * @module tools/domain/tool-grant-policy
 */

import type { ActionTier } from '../../services/actions/action-tiers.js';
import type { ToolAutonomyProfile } from '../registry/autonomy-metadata.js';

type ToolGrantReason =
  | 'ALLOWED'
  | 'ALLOWED_SUPPORT_EXEMPT'
  | 'BLOCKED_CRISIS_ACTIVE'
  | 'BLOCKED_UNVERIFIED_SPEAKER'
  | 'BLOCKED_MINOR_POLICY';

export interface ToolTierPolicyContext {
  readonly crisisActive?: boolean;
  readonly speakerRole?: 'owner' | 'guest' | 'unknown';
  readonly verifiedOwner?: boolean;
  readonly callerIsMinor?: boolean;
  readonly explicitApproval?: boolean;
  readonly supportExempt?: boolean;
}

interface ToolTierPolicyDecision {
  readonly allowed: boolean;
  readonly reason: ToolGrantReason;
  readonly tier: ActionTier;
  readonly requiresConfirmation: boolean;
  readonly refusalMessage?: string;
}

const isHighImpactTier = (tier: ActionTier): boolean =>
  tier === 'T2_EXTERNAL_COMM_OR_WRITE' || tier === 'T3_IRREVERSIBLE_OR_FINANCIAL';

const isUnverifiedSpeaker = (ctx: ToolTierPolicyContext): boolean =>
  ctx.speakerRole === 'guest' || ctx.verifiedOwner === false;

/** Deterministically decide whether a classified tool may execute under the live turn context. */
export function evaluateToolTierPolicy(
  profile: ToolAutonomyProfile,
  ctx: ToolTierPolicyContext
): ToolTierPolicyDecision {
  const tier = profile.actionTier;

  if (ctx.supportExempt) {
    return {
      allowed: true,
      reason: 'ALLOWED_SUPPORT_EXEMPT',
      tier,
      requiresConfirmation: false,
    };
  }

  if (tier === 'T0_READ_ONLY') {
    return {
      allowed: true,
      reason: 'ALLOWED',
      tier,
      requiresConfirmation: false,
    };
  }

  if (isHighImpactTier(tier)) {
    if (ctx.crisisActive) {
      return {
        allowed: false,
        reason: 'BLOCKED_CRISIS_ACTIVE',
        tier,
        requiresConfirmation: true,
        refusalMessage:
          'Holding off on external outreach or irreversible actions right now so we can focus on keeping you supported.',
      };
    }

    if (isUnverifiedSpeaker(ctx)) {
      return {
        allowed: false,
        reason: 'BLOCKED_UNVERIFIED_SPEAKER',
        tier,
        requiresConfirmation: true,
        refusalMessage:
          'I can only run external outreach or financial actions once the account owner is verified.',
      };
    }

    if (ctx.callerIsMinor) {
      return {
        allowed: false,
        reason: 'BLOCKED_MINOR_POLICY',
        tier,
        requiresConfirmation: true,
        refusalMessage:
          'External outreach and irreversible financial actions are disabled on minor accounts.',
      };
    }

    return {
      allowed: true,
      reason: 'ALLOWED',
      tier,
      requiresConfirmation: ctx.explicitApproval !== true,
    };
  }

  // T1_REVERSIBLE_LOCAL: protect financial local state from unverified guests.
  if (profile.ontologyDomain === 'money' && isUnverifiedSpeaker(ctx)) {
    return {
      allowed: false,
      reason: 'BLOCKED_UNVERIFIED_SPEAKER',
      tier,
      requiresConfirmation: true,
      refusalMessage: 'Financial records can only be updated by the verified account owner.',
    };
  }

  return {
    allowed: true,
    reason: 'ALLOWED',
    tier,
    requiresConfirmation: false,
  };
}
