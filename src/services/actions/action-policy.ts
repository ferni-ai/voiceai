/**
 * Fail-closed safety policy, zero-PII audit types, and per-channel rate/budget
 * tracking for UnifiedActionGate.
 *
 * @module services/actions/action-policy
 */

import type {
  CadvAuditInput,
  SasvTelemetry,
  TaintContext,
} from '../../security/voice-shield/index.js';
import { isMemberIdentity } from '../identity/member-identity.js';
import { getTierPolicy, type ActionChannel, type ActionTier } from './action-tiers.js';

export type ActorKind = 'owner' | 'callee' | 'unverified' | 'guest' | 'system';

export interface ActionSafetyState {
  readonly minorHeld?: boolean;
  readonly erasing?: boolean;
  readonly activeCrisis?: boolean;
  /** Set only by live-safety.ts: a callUser dial to the member's own verified number. */
  readonly ownNumberCall?: boolean;
  readonly calleeSpeaker?: boolean;
  readonly speakerVerified?: boolean;
  readonly actorKind?: ActorKind;
  readonly cadvInput?: CadvAuditInput;
  readonly sasvTelemetry?: SasvTelemetry;
  readonly taintContext?: TaintContext;
}

/** The speaker the bridge gateways assume when their caller claims none. */
export const DEFAULT_OWNER_SAFETY: ActionSafetyState = {
  speakerVerified: true,
  actorKind: 'owner',
};

export type ActionDecision = 'allow' | 'deny' | 'needs_confirmation' | 'duplicate';

export type ActionReasonCode =
  | 'ALLOWED_T0_READ'
  | 'ALLOWED_T1_LOCAL'
  | 'ALLOWED_CONFIRMED'
  | 'NEEDS_CONFIRMATION'
  | 'DUPLICATE_IDEMPOTENCY_KEY'
  | 'BLOCKED_NO_OWNER'
  | 'BLOCKED_ERASING'
  | 'BLOCKED_MINOR_HELD'
  | 'BLOCKED_ACTIVE_CRISIS'
  | 'BLOCKED_CALLEE_SPEAKER'
  | 'BLOCKED_UNVERIFIED_SPEAKER'
  | 'BLOCKED_CADV_INJECTION'
  | 'BLOCKED_SASV_SPOOF'
  | 'BLOCKED_SASV_UNVERIFIED'
  | 'BLOCKED_TAINTED_MODALITY'
  | 'BLOCKED_FINANCIAL_DISABLED'
  | 'BLOCKED_PASSKEY_REQUIRED'
  | 'BLOCKED_HASH_MISMATCH'
  | 'BLOCKED_TOKEN_INVALID'
  | 'BLOCKED_TOKEN_EXPIRED'
  | 'BLOCKED_TOKEN_REPLAYED'
  | 'BLOCKED_DRAFT_NOT_FOUND'
  | 'BLOCKED_RATE_LIMIT';

/** Zero-PII audit record: never includes recipient phone/email, names, or bodies. */
export interface ActionAuditRecord {
  readonly actionId: string;
  readonly tier: ActionTier;
  readonly channel: ActionChannel;
  readonly decision: ActionDecision;
  readonly reasonCode: ActionReasonCode;
  readonly actorKind: ActorKind;
  readonly hashPrefix: string;
  readonly timestamp: string;
}

interface SafetyEvaluation {
  readonly blocked: boolean;
  readonly reasonCode?: ActionReasonCode;
  readonly actorKind: ActorKind;
}

export interface ChannelBudgetLimit {
  readonly maxPerWindow: number;
  readonly windowMs: number;
  readonly maxPerDay: number;
}

const DEFAULT_WINDOW_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TRACKED_BUCKETS = 2000;

export function resolveActorKind(safety: ActionSafetyState): ActorKind {
  if (safety.calleeSpeaker === true || safety.actorKind === 'callee') {
    return 'callee';
  }
  if (safety.actorKind === 'guest') {
    return 'guest';
  }
  if (safety.actorKind === 'system' && safety.speakerVerified === true) {
    return 'system';
  }
  if (
    safety.speakerVerified === true &&
    (safety.actorKind === undefined || safety.actorKind === 'owner')
  ) {
    return 'owner';
  }
  return 'unverified';
}

export function evaluateSafetyBlocks(
  tier: ActionTier,
  userId: string,
  safety: ActionSafetyState
): SafetyEvaluation {
  const actorKind = resolveActorKind(safety);
  if (tier === 'T0_READ_ONLY') {
    return { blocked: false, actorKind };
  }

  if (!isMemberIdentity(userId)) {
    return { blocked: true, reasonCode: 'BLOCKED_NO_OWNER', actorKind };
  }
  if (safety.erasing === true) {
    return { blocked: true, reasonCode: 'BLOCKED_ERASING', actorKind };
  }
  // A member's own "call me" still rings through a minor or crisis hold, never an erasure.
  if (safety.minorHeld === true && safety.ownNumberCall !== true) {
    return { blocked: true, reasonCode: 'BLOCKED_MINOR_HELD', actorKind };
  }
  if (safety.activeCrisis === true && safety.ownNumberCall !== true) {
    return { blocked: true, reasonCode: 'BLOCKED_ACTIVE_CRISIS', actorKind };
  }
  if (actorKind === 'callee') {
    return { blocked: true, reasonCode: 'BLOCKED_CALLEE_SPEAKER', actorKind };
  }

  const policy = getTierPolicy(tier);
  if (
    policy.requiresVerifiedSpeaker &&
    (safety.speakerVerified !== true || actorKind === 'unverified' || actorKind === 'guest')
  ) {
    return { blocked: true, reasonCode: 'BLOCKED_UNVERIFIED_SPEAKER', actorKind };
  }

  return { blocked: false, actorKind };
}

export class ChannelBudgetTracker {
  private readonly timestamps = new Map<string, number[]>();
  private readonly overrides: Readonly<Partial<Record<ActionChannel, ChannelBudgetLimit>>>;

  constructor(overrides: Readonly<Partial<Record<ActionChannel, ChannelBudgetLimit>>> = {}) {
    this.overrides = overrides;
  }

  private getLimit(tier: ActionTier, channel: ActionChannel): ChannelBudgetLimit {
    const custom = this.overrides[channel];
    if (custom) return custom;
    const policy = getTierPolicy(tier);
    return {
      maxPerWindow: policy.defaultWindowLimit,
      windowMs: DEFAULT_WINDOW_MS,
      maxPerDay: policy.defaultDailyLimit,
    };
  }

  private prune(bucket: number[], nowMs: number): number[] {
    const dayCutoff = nowMs - DAY_MS;
    return bucket.filter((ts) => ts > dayCutoff);
  }

  canSpend(userId: string, tier: ActionTier, channel: ActionChannel, nowMs: number): boolean {
    const key = `${userId}:${channel}`;
    const limit = this.getLimit(tier, channel);
    const pruned = this.prune(this.timestamps.get(key) ?? [], nowMs);
    if (pruned.length >= limit.maxPerDay) return false;
    const windowCutoff = nowMs - limit.windowMs;
    const inWindow = pruned.filter((ts) => ts > windowCutoff).length;
    return inWindow < limit.maxPerWindow;
  }

  consume(userId: string, tier: ActionTier, channel: ActionChannel, nowMs: number): boolean {
    const key = `${userId}:${channel}`;
    const limit = this.getLimit(tier, channel);
    const pruned = this.prune(this.timestamps.get(key) ?? [], nowMs);
    const windowCutoff = nowMs - limit.windowMs;
    const inWindow = pruned.filter((ts) => ts > windowCutoff).length;
    if (pruned.length >= limit.maxPerDay || inWindow >= limit.maxPerWindow) {
      this.timestamps.set(key, pruned);
      return false;
    }
    if (!this.timestamps.has(key) && this.timestamps.size >= MAX_TRACKED_BUCKETS) {
      const oldestKey = this.timestamps.keys().next().value;
      if (oldestKey !== undefined) this.timestamps.delete(oldestKey);
    }
    pruned.push(nowMs);
    this.timestamps.set(key, pruned);
    return true;
  }
}
