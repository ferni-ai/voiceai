/**
 * Beyond-2030 B1 — Multi-Year Hysteresis & Counterfactual Trajectory Twin
 *
 * Coupled nonlinear dynamical rollout over burnout debt (with asymmetric
 * hysteresis tipping threshold), relational trust capital, skill compounding,
 * and financial runway. Detects cliff edges early and identifies minimal early
 * inflection interventions that avoid hysteresis traps.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/beyond-2030/hysteresis-trajectory-twin
 */

export interface TwinInitialState {
  readonly burnoutDebt: number;
  readonly relationalTrust: number;
  readonly skillCapital: number;
  readonly runwayMonths: number;
  readonly weeklyWorkload: number;
  readonly weeklyRecovery: number;
}

export interface TrajectoryLeverScenario {
  readonly id: string;
  readonly label: string;
  readonly startWeek: number;
  readonly workloadDelta: number;
  readonly recoveryDelta: number;
  readonly trustDelta: number;
  readonly runwayDeltaPerWeek?: number;
}

export interface HysteresisTwinInput {
  readonly initial: TwinInitialState;
  readonly horizonWeeks: number;
  readonly scenarios: readonly TrajectoryLeverScenario[];
  readonly hysteresisCliffThreshold?: number;
}

interface ScenarioRolloutSummary {
  readonly id: string;
  readonly label: string;
  readonly cliffEdgeWeek: number | null;
  readonly trappedWeeks: number;
  readonly peakBurnoutDebt: number;
  readonly terminalBurnoutDebt: number;
  readonly terminalTrust: number;
  readonly terminalSkill: number;
  readonly terminalRunwayMonths: number;
  readonly flourishingScore: number;
}

interface HysteresisTwinReport {
  readonly cliffThreshold: number;
  readonly horizonWeeks: number;
  readonly baseline: ScenarioRolloutSummary;
  readonly scenarios: readonly ScenarioRolloutSummary[];
  readonly bestInflectionScenario: ScenarioRolloutSummary | null;
  readonly preventsBaselineCliff: boolean;
  readonly recommendation: string;
}

const r4 = (v: number): number => Number(v.toFixed(4));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function rolloutScenario(
  initial: TwinInitialState,
  horizonWeeks: number,
  cliffThreshold: number,
  scenario?: TrajectoryLeverScenario
): ScenarioRolloutSummary {
  let burnout = clamp(initial.burnoutDebt, 0, 1);
  let trust = clamp(initial.relationalTrust, 0, 1);
  let skill = clamp(initial.skillCapital, 0, 1);
  let runway = Math.max(0, initial.runwayMonths);

  let cliffEdgeWeek: number | null = burnout >= cliffThreshold ? 0 : null;
  let trappedWeeks = 0;
  let peakBurnout = burnout;

  const baseLoad = clamp(initial.weeklyWorkload, 0, 1.5);
  const baseRec = clamp(initial.weeklyRecovery, 0, 1.5);

  for (let w = 1; w <= horizonWeeks; w += 1) {
    const active = scenario !== undefined && w >= Math.max(1, Math.floor(scenario.startWeek));
    const load = clamp(baseLoad + (active ? scenario.workloadDelta : 0), 0, 1.5);
    const rec = clamp(baseRec + (active ? scenario.recoveryDelta : 0), 0, 1.5);
    const trustInv = active ? scenario.trustDelta : 0;
    const runwayDelta = active ? (scenario.runwayDeltaPerWeek ?? 0) : 0;

    // Asymmetric hysteresis: once burnout crosses cliffThreshold, recovery efficiency drops 70%
    const inHysteresisTrap = burnout >= cliffThreshold;
    const effectiveRecovery = inHysteresisTrap ? rec * 0.3 : rec;
    const netStrain = 0.16 * load - 0.14 * effectiveRecovery;
    const trapDrift = inHysteresisTrap ? 0.015 : 0;
    burnout = clamp(burnout + netStrain + trapDrift, 0, 1);

    if (burnout >= cliffThreshold) {
      trappedWeeks += 1;
      if (cliffEdgeWeek === null) cliffEdgeWeek = w;
    }
    if (burnout > peakBurnout) peakBurnout = burnout;

    // Coupled spillover: burnout erodes relational trust and slows skill compounding
    const trustErosion = burnout > 0.65 ? 0.035 * (burnout - 0.65) : 0;
    trust = clamp(trust + 0.025 * trustInv - trustErosion, 0, 1);
    const skillGain = 0.012 * Math.max(0, 1 - 1.15 * burnout) * (0.5 + 0.5 * load);
    skill = clamp(skill + skillGain, 0, 1);
    runway = Math.max(0, runway + runwayDelta);
  }

  const runwayNorm = clamp(runway / 12, 0, 1);
  const trapPenalty = 0.25 * (trappedWeeks / Math.max(1, horizonWeeks));
  const flourishingScore = r4(
    clamp(0.34 * (1 - burnout) + 0.3 * trust + 0.22 * skill + 0.14 * runwayNorm - trapPenalty, 0, 1)
  );

  return {
    id: scenario?.id.trim().slice(0, 48) ?? 'baseline',
    label: scenario?.label.trim().slice(0, 120) ?? 'Current trajectory (no change)',
    cliffEdgeWeek,
    trappedWeeks,
    peakBurnoutDebt: r4(peakBurnout),
    terminalBurnoutDebt: r4(burnout),
    terminalTrust: r4(trust),
    terminalSkill: r4(skill),
    terminalRunwayMonths: r4(runway),
    flourishingScore,
  };
}

/**
 * Simulates baseline vs candidate counterfactual life-trajectory levers under
 * nonlinear burnout hysteresis and identifies the highest-leverage cliff-avoiding move.
 */
export function simulateHysteresisTrajectoryTwin(input: HysteresisTwinInput): HysteresisTwinReport {
  const horizonWeeks = clamp(Math.floor(input.horizonWeeks), 4, 104);
  const cliffThreshold = clamp(input.hysteresisCliffThreshold ?? 0.72, 0.45, 0.92);

  const baseline = rolloutScenario(input.initial, horizonWeeks, cliffThreshold);
  const scenarios = input.scenarios
    .slice(0, 6)
    .map((sc) => rolloutScenario(input.initial, horizonWeeks, cliffThreshold, sc))
    .sort((a, b) => b.flourishingScore - a.flourishingScore);

  const best = scenarios[0] ?? null;
  const preventsBaselineCliff =
    baseline.cliffEdgeWeek !== null && best !== null && best.cliffEdgeWeek === null;

  let recommendation: string;
  if (preventsBaselineCliff && best) {
    recommendation = `Baseline crosses the burnout hysteresis cliff at week ${baseline.cliffEdgeWeek}; "${best.label}" avoids the trap completely (+${r4(best.flourishingScore - baseline.flourishingScore)} flourishing).`;
  } else if (baseline.cliffEdgeWeek !== null) {
    recommendation = `Baseline crosses the burnout hysteresis cliff at week ${baseline.cliffEdgeWeek} (${baseline.trappedWeeks} trapped weeks); earlier or stronger recovery relief is needed before crossing.`;
  } else {
    recommendation =
      'Current trajectory remains safely below the burnout hysteresis threshold across the full horizon.';
  }

  return {
    cliffThreshold,
    horizonWeeks,
    baseline,
    scenarios,
    bestInflectionScenario: best,
    preventsBaselineCliff,
    recommendation,
  };
}
