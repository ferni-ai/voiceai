/**
 * Closed-Loop Behavioral Outcome & Life-Ledger Attributor
 *
 * Pure deterministic attribution engine closing the open loop between proactive
 * check-ins / memory interventions and verified behavioral follow-through.
 * Computes completion rate, baseline uplift, user regret/opt-out rate, per-channel
 * effectiveness, and emits a closed-loop policy action (`scale_up` | `maintain` |
 * `throttle` | `pause`).
 *
 * @module observability/outcome-ledger-attributor
 */

type OutcomeStatus = 'completed' | 'partial' | 'missed' | 'declined';
type PolicyAction = 'scale_up' | 'maintain' | 'throttle' | 'pause';

export interface InterventionOutcomeRecord {
  interventionId: string;
  channel: 'voice_checkin' | 'proactive_memory' | 'sms_nudge' | 'briefing';
  outcome: OutcomeStatus;
  /** Optional user-reported helpfulness in [0, 1]. */
  helpfulnessScore?: number;
  /** Time from intervention to verified behavior in hours. */
  hoursToOutcome?: number;
}

export interface OutcomeAttributionInput {
  policyId: string;
  records: InterventionOutcomeRecord[];
  /** Baseline behavioral completion rate without proactive intervention [0, 1]. */
  baselineCompletionRate: number;
  minSampleSize?: number;
  maxRegretRate?: number;
  targetUplift?: number;
}

interface ChannelBreakdown {
  channel: InterventionOutcomeRecord['channel'];
  total: number;
  effectiveRate: number;
  regretRate: number;
}

interface OutcomeAttributionReport {
  policyId: string;
  action: PolicyAction;
  rationale: string;
  totalInterventions: number;
  effectiveCompletionRate: number;
  baselineCompletionRate: number;
  uplift: number;
  regretRate: number;
  avgHelpfulness: number | null;
  medianHoursToOutcome: number | null;
  channels: ChannelBreakdown[];
}

const DEFAULT_MIN_SAMPLES = 20;
const DEFAULT_MAX_REGRET_RATE = 0.15;
const DEFAULT_TARGET_UPLIFT = 0.08;

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function outcomeWeight(status: OutcomeStatus): number {
  if (status === 'completed') return 1;
  if (status === 'partial') return 0.5;
  return 0;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return round4(sorted[mid] ?? 0);
  }
  return round4(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

function buildChannelBreakdown(records: InterventionOutcomeRecord[]): ChannelBreakdown[] {
  const grouped = new Map<InterventionOutcomeRecord['channel'], InterventionOutcomeRecord[]>();
  for (const r of records) {
    const bucket = grouped.get(r.channel) ?? [];
    bucket.push(r);
    grouped.set(r.channel, bucket);
  }

  const channels: ChannelBreakdown[] = [];
  for (const [channel, items] of grouped) {
    const total = items.length;
    const weighted = items.reduce((sum, i) => sum + outcomeWeight(i.outcome), 0);
    const declined = items.filter((i) => i.outcome === 'declined').length;
    channels.push({
      channel,
      total,
      effectiveRate: round4(weighted / total),
      regretRate: round4(declined / total),
    });
  }
  return channels.sort((a, b) => b.effectiveRate - a.effectiveRate);
}

function decidePolicyAction(params: {
  total: number;
  minSamples: number;
  uplift: number;
  targetUplift: number;
  regretRate: number;
  maxRegretRate: number;
}): { action: PolicyAction; rationale: string } {
  if (params.total === 0) {
    return { action: 'maintain', rationale: 'No intervention outcomes recorded yet' };
  }
  if (params.regretRate > params.maxRegretRate) {
    return {
      action: 'pause',
      rationale: `Decline/regret rate ${params.regretRate} exceeds ceiling ${params.maxRegretRate}`,
    };
  }
  if (params.total < params.minSamples) {
    return {
      action: 'maintain',
      rationale: `Collecting closed-loop outcomes (${params.total}/${params.minSamples} samples)`,
    };
  }
  if (params.uplift < 0) {
    return {
      action: 'throttle',
      rationale: `Negative behavioral uplift (${params.uplift}) relative to baseline`,
    };
  }
  if (params.uplift >= params.targetUplift) {
    return {
      action: 'scale_up',
      rationale: `Confirmed +${params.uplift} behavioral uplift (>= +${params.targetUplift}) with low regret (${params.regretRate})`,
    };
  }
  return {
    action: 'maintain',
    rationale: `Modest positive uplift (+${params.uplift}) within safe regret bounds`,
  };
}

export function attributeBehavioralOutcomes(
  input: OutcomeAttributionInput
): OutcomeAttributionReport {
  const minSamples = input.minSampleSize ?? DEFAULT_MIN_SAMPLES;
  const maxRegretRate = input.maxRegretRate ?? DEFAULT_MAX_REGRET_RATE;
  const targetUplift = input.targetUplift ?? DEFAULT_TARGET_UPLIFT;
  const total = input.records.length;

  const weightedSum = input.records.reduce((sum, r) => sum + outcomeWeight(r.outcome), 0);
  const effectiveCompletionRate = total === 0 ? 0 : round4(weightedSum / total);
  const baselineCompletionRate = round4(Math.max(0, Math.min(1, input.baselineCompletionRate)));
  const uplift = total === 0 ? 0 : round4(effectiveCompletionRate - baselineCompletionRate);
  const declinedCount = input.records.filter((r) => r.outcome === 'declined').length;
  const regretRate = total === 0 ? 0 : round4(declinedCount / total);

  const helpfulScores = input.records
    .map((r) => r.helpfulnessScore)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgHelpfulness =
    helpfulScores.length === 0
      ? null
      : round4(helpfulScores.reduce((a, b) => a + b, 0) / helpfulScores.length);

  const hours = input.records
    .map((r) => r.hoursToOutcome)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);

  const { action, rationale } = decidePolicyAction({
    total,
    minSamples,
    uplift,
    targetUplift,
    regretRate,
    maxRegretRate,
  });

  return {
    policyId: input.policyId,
    action,
    rationale,
    totalInterventions: total,
    effectiveCompletionRate,
    baselineCompletionRate,
    uplift,
    regretRate,
    avgHelpfulness,
    medianHoursToOutcome: computeMedian(hours),
    channels: buildChannelBreakdown(input.records),
  };
}
