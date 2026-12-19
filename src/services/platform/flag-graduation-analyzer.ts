/**
 * Feature-Flag Graduation & Dead-Flag Pruner Analyzer
 *
 * Pure telemetry-backed lifecycle analyzer for feature-flag sprawl:
 * - Classifies flags into ready_to_graduate, ready_to_remove, stale_orphan,
 *   active_experiment, or permanent_killswitch
 * - Tracks estimated active flags per call against the BigQuery 200-item event cap
 * - Ranks highest-leverage pruning/graduation candidates to shrink combinatorial branching
 */

export type FlagCategory = 'experiment' | 'rollout' | 'killswitch' | 'ops';

export interface FlagTelemetryRecord {
  readonly name: string;
  readonly category: FlagCategory;
  readonly defaultEnabled: boolean;
  readonly enabledCallRatio: number;
  readonly daysSinceLastToggle: number;
  readonly callSites: number;
  readonly guardrailRegressionCount: number;
}

export interface FlagGraduationOptions {
  readonly minStableDays?: number;
  readonly graduateRatioThreshold?: number;
  readonly removeRatioThreshold?: number;
  readonly bigQueryActiveCap?: number;
}

type FlagLifecycleAction =
  | 'ready_to_graduate'
  | 'ready_to_remove'
  | 'stale_orphan'
  | 'active_experiment'
  | 'permanent_killswitch';

interface FlagLifecycleDecision {
  readonly name: string;
  readonly action: FlagLifecycleAction;
  readonly priority: 'high' | 'medium' | 'low';
  readonly reason: string;
  readonly freesActiveSlot: boolean;
}

export interface FlagGraduationReport {
  readonly totalFlags: number;
  readonly estimatedActivePerCall: number;
  readonly bigQueryActiveCap: number;
  readonly overBigQueryCapBy: number;
  readonly counts: {
    readonly readyToGraduate: number;
    readonly readyToRemove: number;
    readonly staleOrphan: number;
    readonly activeExperiment: number;
    readonly permanentKillswitch: number;
  };
  readonly topPruningCandidates: readonly FlagLifecycleDecision[];
  readonly decisions: readonly FlagLifecycleDecision[];
}

interface ResolvedOptions {
  readonly minStableDays: number;
  readonly graduateRatioThreshold: number;
  readonly removeRatioThreshold: number;
  readonly bigQueryActiveCap: number;
}

const DEFAULT_OPTIONS: ResolvedOptions = {
  minStableDays: 30,
  graduateRatioThreshold: 0.99,
  removeRatioThreshold: 0.01,
  bigQueryActiveCap: 200,
};

function clampRatio(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function classifyFlag(flag: FlagTelemetryRecord, opts: ResolvedOptions): FlagLifecycleDecision {
  const ratio = clampRatio(flag.enabledCallRatio);

  if (flag.callSites <= 0) {
    return {
      name: flag.name,
      action: 'stale_orphan',
      priority: 'high',
      reason: 'zero_runtime_call_sites',
      freesActiveSlot: flag.defaultEnabled || ratio >= 0.5,
    };
  }

  if (flag.category === 'killswitch') {
    return {
      name: flag.name,
      action: 'permanent_killswitch',
      priority: 'low',
      reason: 'retained_operational_killswitch',
      freesActiveSlot: false,
    };
  }

  const stable = flag.daysSinceLastToggle >= opts.minStableDays;
  const cleanGuardrails = flag.guardrailRegressionCount <= 0;

  if (stable && cleanGuardrails && ratio >= opts.graduateRatioThreshold) {
    return {
      name: flag.name,
      action: 'ready_to_graduate',
      priority: flag.callSites >= 5 ? 'high' : 'medium',
      reason: `enabled_${String(Math.round(ratio * 100))}pct_for_${String(flag.daysSinceLastToggle)}d`,
      freesActiveSlot: true,
    };
  }

  if (stable && ratio <= opts.removeRatioThreshold) {
    return {
      name: flag.name,
      action: 'ready_to_remove',
      priority: 'high',
      reason: `inactive_${String(Math.round(ratio * 100))}pct_for_${String(flag.daysSinceLastToggle)}d`,
      freesActiveSlot: flag.defaultEnabled,
    };
  }

  return {
    name: flag.name,
    action: 'active_experiment',
    priority: 'low',
    reason: cleanGuardrails ? 'in_active_rollout_window' : 'guardrail_regressions_present',
    freesActiveSlot: false,
  };
}

function priorityRank(p: FlagLifecycleDecision['priority']): number {
  if (p === 'high') return 0;
  if (p === 'medium') return 1;
  return 2;
}

export function analyzeFlagGraduations(
  flags: readonly FlagTelemetryRecord[],
  options?: FlagGraduationOptions
): FlagGraduationReport {
  const opts: ResolvedOptions = {
    minStableDays: Math.max(1, options?.minStableDays ?? DEFAULT_OPTIONS.minStableDays),
    graduateRatioThreshold: clampRatio(
      options?.graduateRatioThreshold ?? DEFAULT_OPTIONS.graduateRatioThreshold
    ),
    removeRatioThreshold: clampRatio(
      options?.removeRatioThreshold ?? DEFAULT_OPTIONS.removeRatioThreshold
    ),
    bigQueryActiveCap: Math.max(1, options?.bigQueryActiveCap ?? DEFAULT_OPTIONS.bigQueryActiveCap),
  };

  const decisions = flags.map((flag) => classifyFlag(flag, opts));
  const counts = {
    readyToGraduate: 0,
    readyToRemove: 0,
    staleOrphan: 0,
    activeExperiment: 0,
    permanentKillswitch: 0,
  };

  for (const d of decisions) {
    if (d.action === 'ready_to_graduate') counts.readyToGraduate += 1;
    else if (d.action === 'ready_to_remove') counts.readyToRemove += 1;
    else if (d.action === 'stale_orphan') counts.staleOrphan += 1;
    else if (d.action === 'active_experiment') counts.activeExperiment += 1;
    else counts.permanentKillswitch += 1;
  }

  const estimatedActivePerCall = Math.round(
    flags.reduce((sum, f) => sum + clampRatio(f.enabledCallRatio), 0)
  );
  const overBigQueryCapBy = Math.max(0, estimatedActivePerCall - opts.bigQueryActiveCap);

  const topPruningCandidates = decisions
    .filter(
      (d) =>
        d.action === 'stale_orphan' ||
        d.action === 'ready_to_graduate' ||
        d.action === 'ready_to_remove'
    )
    .sort((a, b) => {
      if (a.freesActiveSlot !== b.freesActiveSlot) return a.freesActiveSlot ? -1 : 1;
      const prDiff = priorityRank(a.priority) - priorityRank(b.priority);
      return prDiff !== 0 ? prDiff : a.name.localeCompare(b.name);
    })
    .slice(0, 25);

  return {
    totalFlags: flags.length,
    estimatedActivePerCall,
    bigQueryActiveCap: opts.bigQueryActiveCap,
    overBigQueryCapBy,
    counts,
    topPruningCandidates,
    decisions,
  };
}
