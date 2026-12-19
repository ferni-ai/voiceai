/**
 * Closed-Loop Behavioral Outcome & Intervention Attribution Engine.
 *
 * Attributes observed behavioral outcomes (habit follow-through, check-in completion,
 * emotional recovery) back to prior proactive nudges/interventions using exponential
 * time-decay weighting, computing category uplift and policy actions (promote, keep,
 * throttle, suppress) so low-signal nudges are automatically suppressed.
 *
 * @module services/platform/outcome-attribution-engine
 */

export type InterventionChannel = 'voice_checkin' | 'sms_nudge' | 'push_prompt' | 'in_call_prompt';

export interface InterventionEvent {
  readonly id: string;
  readonly category: string;
  readonly channel: InterventionChannel;
  readonly deliveredAtMs: number;
  readonly costWeight?: number;
}

export interface BehavioralOutcomeEvent {
  readonly id: string;
  readonly category: string;
  readonly observedAtMs: number;
  readonly completed: boolean;
  readonly upliftScore: number;
}

export interface OutcomeAttributionConfig {
  readonly windowMs: number;
  readonly halfLifeMs: number;
  readonly minSampleCount: number;
  readonly suppressBelowUplift: number;
  readonly promoteAboveUplift: number;
}

export const DEFAULT_OUTCOME_ATTRIBUTION_CONFIG: OutcomeAttributionConfig = {
  windowMs: 72 * 60 * 60 * 1000,
  halfLifeMs: 24 * 60 * 60 * 1000,
  minSampleCount: 3,
  suppressBelowUplift: 0.05,
  promoteAboveUplift: 0.35,
};

type CategoryPolicyAction = 'promote' | 'keep' | 'throttle' | 'suppress' | 'insufficient_data';

interface CategoryAttributionSummary {
  readonly category: string;
  readonly interventionsSent: number;
  readonly attributedOutcomes: number;
  readonly followThroughRate: number;
  readonly weightedUplift: number;
  readonly action: CategoryPolicyAction;
}

export interface OutcomeAttributionReport {
  readonly totalInterventions: number;
  readonly totalOutcomes: number;
  readonly attributedOutcomeCount: number;
  readonly overallWeightedUplift: number;
  readonly categories: readonly CategoryAttributionSummary[];
  readonly suppressedCategories: readonly string[];
  readonly promotedCategories: readonly string[];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clampUplift(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function decayWeight(elapsedMs: number, halfLifeMs: number): number {
  if (halfLifeMs <= 0) return 1;
  return Math.pow(0.5, elapsedMs / halfLifeMs);
}

function resolveCategoryAction(
  interventionsSent: number,
  weightedUplift: number,
  followThroughRate: number,
  config: OutcomeAttributionConfig
): CategoryPolicyAction {
  if (interventionsSent < config.minSampleCount) return 'insufficient_data';
  if (weightedUplift < config.suppressBelowUplift || followThroughRate < 0.15) return 'suppress';
  if (weightedUplift >= config.promoteAboveUplift && followThroughRate >= 0.5) return 'promote';
  if (weightedUplift < config.promoteAboveUplift * 0.5) return 'throttle';
  return 'keep';
}

function scoreCategory(
  category: string,
  interventions: readonly InterventionEvent[],
  outcomes: readonly BehavioralOutcomeEvent[],
  config: OutcomeAttributionConfig
): CategoryAttributionSummary {
  let attributedCount = 0;
  let completedWeightSum = 0;
  let upliftWeightSum = 0;
  let totalWeight = 0;

  for (const outcome of outcomes) {
    let bestWeight = 0;
    for (const intervention of interventions) {
      const elapsed = outcome.observedAtMs - intervention.deliveredAtMs;
      if (elapsed < 0 || elapsed > config.windowMs) continue;
      const costFactor =
        intervention.costWeight !== undefined && intervention.costWeight > 0
          ? 1 / intervention.costWeight
          : 1;
      const weight = decayWeight(elapsed, config.halfLifeMs) * costFactor;
      if (weight > bestWeight) bestWeight = weight;
    }

    if (bestWeight > 0) {
      attributedCount++;
      totalWeight += bestWeight;
      upliftWeightSum += clampUplift(outcome.upliftScore) * bestWeight;
      if (outcome.completed) completedWeightSum += bestWeight;
    }
  }

  const followThroughRate = totalWeight > 0 ? round4(completedWeightSum / totalWeight) : 0;
  const weightedUplift = totalWeight > 0 ? round4(upliftWeightSum / totalWeight) : 0;
  const action = resolveCategoryAction(
    interventions.length,
    weightedUplift,
    followThroughRate,
    config
  );

  return {
    category,
    interventionsSent: interventions.length,
    attributedOutcomes: attributedCount,
    followThroughRate,
    weightedUplift,
    action,
  };
}

export function attributeBehavioralOutcomes(
  interventions: readonly InterventionEvent[],
  outcomes: readonly BehavioralOutcomeEvent[],
  config: OutcomeAttributionConfig = DEFAULT_OUTCOME_ATTRIBUTION_CONFIG
): OutcomeAttributionReport {
  const byCategory = new Map<
    string,
    { interventions: InterventionEvent[]; outcomes: BehavioralOutcomeEvent[] }
  >();

  for (const item of interventions) {
    const bucket = byCategory.get(item.category) ?? { interventions: [], outcomes: [] };
    bucket.interventions.push(item);
    byCategory.set(item.category, bucket);
  }
  for (const out of outcomes) {
    const bucket = byCategory.get(out.category) ?? { interventions: [], outcomes: [] };
    bucket.outcomes.push(out);
    byCategory.set(out.category, bucket);
  }

  const categories = [...byCategory.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, bucket]) =>
      scoreCategory(category, bucket.interventions, bucket.outcomes, config)
    );

  const attributedOutcomeCount = categories.reduce((sum, c) => sum + c.attributedOutcomes, 0);
  const overallWeightedUplift =
    attributedOutcomeCount > 0
      ? round4(
          categories.reduce((sum, c) => sum + c.weightedUplift * c.attributedOutcomes, 0) /
            attributedOutcomeCount
        )
      : 0;

  return {
    totalInterventions: interventions.length,
    totalOutcomes: outcomes.length,
    attributedOutcomeCount,
    overallWeightedUplift,
    categories,
    suppressedCategories: categories.filter((c) => c.action === 'suppress').map((c) => c.category),
    promotedCategories: categories.filter((c) => c.action === 'promote').map((c) => c.category),
  };
}
