/**
 * Feature-Flag Graduation & Combinatorial Sprawl Auditor.
 *
 * Addresses flag-sprawl debt (e.g. 376 flags with 210–255 active per call
 * exceeding BigQuery's 200-item `call_events` cap): classifies flags ready to
 * graduate (100% rolled out beyond stabilization window), flags safe to delete
 * (0% rollout / expired), hot-path combinatorial branching risk, and BigQuery
 * active-flag budget compliance.
 *
 * @module services/platform/flag-graduation-auditor
 */

export interface FlagAuditEntry {
  readonly flagName: string;
  readonly rolloutPct: number; // 0..100
  readonly daysSinceLastChange: number;
  readonly isHotPath: boolean;
  readonly isPermanentKillSwitch?: boolean;
  readonly owner?: string;
}

export interface FlagAuditInput {
  readonly flags: readonly FlagAuditEntry[];
  readonly maxActiveFlagsBudget?: number; // default 150 (headroom under BQ 200 cap)
  readonly graduationDaysThreshold?: number; // default 30 days
  readonly deadFlagDaysThreshold?: number; // default 45 days
}

type FlagRecommendationAction =
  | 'graduate_and_inline_true'
  | 'delete_dead_flag'
  | 'assign_owner'
  | 'keep_active_experiment'
  | 'keep_kill_switch';

interface FlagAuditFinding {
  readonly flagName: string;
  readonly action: FlagRecommendationAction;
  readonly reason: string;
}

interface FlagGraduationAuditReport {
  readonly totalFlags: number;
  readonly activeFlagsCount: number;
  readonly activeBudget: number;
  readonly overActiveBudgetBy: number;
  readonly hotPathBranchingFlags: number;
  readonly graduateCandidates: readonly string[];
  readonly deleteCandidates: readonly string[];
  readonly unownedFlags: readonly string[];
  readonly findings: readonly FlagAuditFinding[];
  readonly healthVerdict: 'healthy' | 'sprawl_warning' | 'bq_budget_breached';
}

const DEFAULT_MAX_ACTIVE_BUDGET = 150;
const DEFAULT_GRADUATION_DAYS = 30;
const DEFAULT_DEAD_DAYS = 45;

function evaluateFlag(
  entry: FlagAuditEntry,
  graduationDays: number,
  deadDays: number
): FlagAuditFinding {
  if (entry.isPermanentKillSwitch === true) {
    return {
      flagName: entry.flagName,
      action: 'keep_kill_switch',
      reason: 'Permanent operational kill-switch exempted from graduation.',
    };
  }
  if (entry.rolloutPct >= 100 && entry.daysSinceLastChange >= graduationDays) {
    return {
      flagName: entry.flagName,
      action: 'graduate_and_inline_true',
      reason: `At 100% rollout for ${entry.daysSinceLastChange}d (>= ${graduationDays}d threshold).`,
    };
  }
  if (entry.rolloutPct <= 0 && entry.daysSinceLastChange >= deadDays) {
    return {
      flagName: entry.flagName,
      action: 'delete_dead_flag',
      reason: `At 0% rollout for ${entry.daysSinceLastChange}d (>= ${deadDays}d threshold).`,
    };
  }
  if (entry.owner === undefined || entry.owner.trim() === '') {
    return {
      flagName: entry.flagName,
      action: 'assign_owner',
      reason: 'Active flag missing accountable owner metadata.',
    };
  }
  return {
    flagName: entry.flagName,
    action: 'keep_active_experiment',
    reason: `Active rollout (${entry.rolloutPct}%, changed ${entry.daysSinceLastChange}d ago).`,
  };
}

function classifyHealthVerdict(
  overActiveBudgetBy: number,
  cleanupCandidateCount: number,
  hotPathBranchingFlags: number
): FlagGraduationAuditReport['healthVerdict'] {
  if (overActiveBudgetBy > 0) return 'bq_budget_breached';
  if (cleanupCandidateCount >= 5 || hotPathBranchingFlags > 12) return 'sprawl_warning';
  return 'healthy';
}

export function auditFeatureFlagSprawl(input: FlagAuditInput): FlagGraduationAuditReport {
  const activeBudget = Math.max(10, input.maxActiveFlagsBudget ?? DEFAULT_MAX_ACTIVE_BUDGET);
  const graduationDays = Math.max(1, input.graduationDaysThreshold ?? DEFAULT_GRADUATION_DAYS);
  const deadDays = Math.max(1, input.deadFlagDaysThreshold ?? DEFAULT_DEAD_DAYS);

  let activeFlagsCount = 0;
  let hotPathBranchingFlags = 0;
  const graduateCandidates: string[] = [];
  const deleteCandidates: string[] = [];
  const unownedFlags: string[] = [];
  const findings: FlagAuditFinding[] = [];

  for (const entry of input.flags) {
    if (entry.rolloutPct > 0) activeFlagsCount += 1;
    if (entry.isHotPath && entry.rolloutPct > 0 && entry.rolloutPct < 100) {
      hotPathBranchingFlags += 1;
    }
    if (entry.owner === undefined || entry.owner.trim() === '') {
      unownedFlags.push(entry.flagName);
    }

    const finding = evaluateFlag(entry, graduationDays, deadDays);
    findings.push(finding);
    if (finding.action === 'graduate_and_inline_true') graduateCandidates.push(entry.flagName);
    else if (finding.action === 'delete_dead_flag') deleteCandidates.push(entry.flagName);
  }

  const overActiveBudgetBy = Math.max(0, activeFlagsCount - activeBudget);
  const healthVerdict = classifyHealthVerdict(
    overActiveBudgetBy,
    graduateCandidates.length + deleteCandidates.length,
    hotPathBranchingFlags
  );

  return {
    totalFlags: input.flags.length,
    activeFlagsCount,
    activeBudget,
    overActiveBudgetBy,
    hotPathBranchingFlags,
    graduateCandidates,
    deleteCandidates,
    unownedFlags,
    findings,
    healthVerdict,
  };
}
