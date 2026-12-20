/**
 * Feature-Flag Sprawl & Graduation Auditor
 *
 * Pure deterministic evaluator that audits runtime feature-flag registries
 * against the BigQuery `call_events` 200-flag ceiling, flags graduated 100%
 * rollouts and stale dead flags for deletion, and projects post-cleanup active
 * flag counts per call.
 *
 * @module observability/flag-sprawl-graduation-auditor
 */

export interface FeatureFlagAuditInput {
  name: string;
  enabledByDefault: boolean;
  rolloutPercent: number;
  ageDays: number;
  isKillSwitch?: boolean;
  owner?: string;
  lastEvaluatedDaysAgo?: number;
}

export interface FlagSprawlAuditOptions {
  maxActivePerCall?: number;
  staleThresholdDays?: number;
  graduationThresholdDays?: number;
}

type FlagLifecycleAction =
  'graduated_delete' | 'stale_dead' | 'active_experiment' | 'permanent_killswitch';

interface FlagRecommendation {
  name: string;
  action: FlagLifecycleAction;
  isActivePerCall: boolean;
  missingOwner: boolean;
  reason: string;
}

export interface FlagSprawlAuditReport {
  status: 'healthy' | 'cleanup_recommended' | 'over_bq_cap';
  totalFlags: number;
  activePerCallCount: number;
  maxActivePerCall: number;
  bqCapHeadroom: number;
  removableCount: number;
  projectedActivePerCall: number;
  missingOwnerCount: number;
  countsByAction: Record<FlagLifecycleAction, number>;
  recommendations: FlagRecommendation[];
}

const DEFAULT_MAX_ACTIVE_PER_CALL = 200;
const DEFAULT_STALE_DAYS = 60;
const DEFAULT_GRADUATION_DAYS = 30;

function classifyFlag(
  flag: FeatureFlagAuditInput,
  staleThresholdDays: number,
  graduationThresholdDays: number
): { action: FlagLifecycleAction; reason: string } {
  if (flag.isKillSwitch) {
    return {
      action: 'permanent_killswitch',
      reason: 'Operational kill switch retained permanently.',
    };
  }

  if (
    flag.rolloutPercent >= 100 &&
    flag.enabledByDefault &&
    flag.ageDays >= graduationThresholdDays
  ) {
    return {
      action: 'graduated_delete',
      reason: `At 100% rollout for ${flag.ageDays}d (>= ${graduationThresholdDays}d); inline code path and delete flag.`,
    };
  }

  const unusedLongEnough =
    flag.lastEvaluatedDaysAgo !== undefined && flag.lastEvaluatedDaysAgo >= staleThresholdDays;
  const zeroRolloutStale =
    flag.rolloutPercent <= 0 && !flag.enabledByDefault && flag.ageDays >= staleThresholdDays;

  if (unusedLongEnough || zeroRolloutStale) {
    return {
      action: 'stale_dead',
      reason: unusedLongEnough
        ? `Not evaluated for ${flag.lastEvaluatedDaysAgo}d (>= ${staleThresholdDays}d); remove dead flag.`
        : `Disabled at 0% rollout for ${flag.ageDays}d (>= ${staleThresholdDays}d); remove dead flag.`,
    };
  }

  return {
    action: 'active_experiment',
    reason: 'Active experiment within lifecycle window.',
  };
}

function resolveAuditStatus(
  activePerCallCount: number,
  maxActivePerCall: number,
  removableCount: number,
  missingOwnerCount: number
): FlagSprawlAuditReport['status'] {
  if (activePerCallCount > maxActivePerCall) return 'over_bq_cap';
  if (removableCount > 0 || missingOwnerCount > 0) return 'cleanup_recommended';
  return 'healthy';
}

function isFlagMissingOwner(flag: FeatureFlagAuditInput): boolean {
  return !flag.owner || flag.owner.trim().length === 0;
}

export function auditFeatureFlagSprawl(
  flags: FeatureFlagAuditInput[],
  options: FlagSprawlAuditOptions = {}
): FlagSprawlAuditReport {
  const maxActivePerCall = options.maxActivePerCall ?? DEFAULT_MAX_ACTIVE_PER_CALL;
  const staleThresholdDays = options.staleThresholdDays ?? DEFAULT_STALE_DAYS;
  const graduationThresholdDays = options.graduationThresholdDays ?? DEFAULT_GRADUATION_DAYS;

  const countsByAction: Record<FlagLifecycleAction, number> = {
    graduated_delete: 0,
    stale_dead: 0,
    active_experiment: 0,
    permanent_killswitch: 0,
  };

  let activePerCallCount = 0;
  let removableActiveCount = 0;
  let missingOwnerCount = 0;
  const recommendations: FlagRecommendation[] = [];

  for (const flag of flags) {
    const isActivePerCall = flag.enabledByDefault || flag.rolloutPercent > 0;
    const missingOwner = isFlagMissingOwner(flag);
    if (isActivePerCall) activePerCallCount += 1;
    if (missingOwner) missingOwnerCount += 1;

    const { action, reason } = classifyFlag(flag, staleThresholdDays, graduationThresholdDays);
    countsByAction[action] += 1;

    const isRemovable = action === 'graduated_delete' || action === 'stale_dead';
    if (isRemovable && isActivePerCall) removableActiveCount += 1;
    if (isRemovable || missingOwner) {
      recommendations.push({ name: flag.name, action, isActivePerCall, missingOwner, reason });
    }
  }

  const removableCount = countsByAction.graduated_delete + countsByAction.stale_dead;
  const projectedActivePerCall = Math.max(0, activePerCallCount - removableActiveCount);

  return {
    status: resolveAuditStatus(
      activePerCallCount,
      maxActivePerCall,
      removableCount,
      missingOwnerCount
    ),
    totalFlags: flags.length,
    activePerCallCount,
    maxActivePerCall,
    bqCapHeadroom: maxActivePerCall - activePerCallCount,
    removableCount,
    projectedActivePerCall,
    missingOwnerCount,
    countsByAction,
    recommendations,
  };
}
