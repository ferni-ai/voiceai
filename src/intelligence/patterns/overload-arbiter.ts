/**
 * Cross-Domain Overload & Recovery Arbiter (L5 Better-Than-Human Loop).
 *
 * Combines signals across Health/Sleep, Calendar Density, and Open Commitments/
 * Priorities to detect compounding overload early and stage a concrete,
 * L3-confirmable recovery proposal (e.g., block recovery time + defer low-priority
 * commitment) before burnout hits.
 *
 * @module intelligence/patterns/overload-arbiter
 */

export interface OverloadArbiterInput {
  readonly userId: string;
  /** Latest self-reported capacity or recovery score on a 0-10 scale (optional). */
  readonly capacityScore?: number | null;
  /** Latest sleep hours (optional). */
  readonly sleepHours?: number | null;
  /** Number of meetings scheduled today (optional). */
  readonly meetingsToday?: number | null;
  /** Total scheduled meeting minutes today (optional). */
  readonly meetingMinutesToday?: number | null;
  /** Number of overdue active commitments (optional). */
  readonly overdueCommitments?: number | null;
  /** Number of active top priorities (optional). */
  readonly activePriorities?: number | null;
}

type OverloadSeverity = 'low' | 'elevated' | 'critical';

export interface OverloadAssessment {
  readonly severity: OverloadSeverity;
  /** Normalized overload score in [0, 1]. */
  readonly score: number;
  readonly drivers: readonly string[];
  readonly recommendedAction: string | null;
}

/**
 * Pure cross-domain overload scorer. Triggers `elevated` when >=2 domains compound
 * (score >= 0.55) and `critical` when >= 0.80.
 */
export function evaluateCrossDomainOverload(input: OverloadArbiterInput): OverloadAssessment {
  const drivers: string[] = [];
  let score = 0;

  if (typeof input.capacityScore === 'number' && Number.isFinite(input.capacityScore)) {
    if (input.capacityScore <= 3) {
      score += 0.4;
      drivers.push(`low capacity (${input.capacityScore}/10)`);
    } else if (input.capacityScore <= 5) {
      score += 0.2;
      drivers.push(`strained capacity (${input.capacityScore}/10)`);
    }
  }

  if (typeof input.sleepHours === 'number' && Number.isFinite(input.sleepHours)) {
    if (input.sleepHours < 5.5) {
      score += 0.35;
      drivers.push(`sleep debt (${input.sleepHours.toFixed(1)}h)`);
    } else if (input.sleepHours < 6.5) {
      score += 0.18;
      drivers.push(`short sleep (${input.sleepHours.toFixed(1)}h)`);
    }
  }

  const meetings = input.meetingsToday ?? 0;
  const mins = input.meetingMinutesToday ?? 0;
  if (meetings >= 6 || mins >= 300) {
    score += 0.3;
    drivers.push(`heavy calendar (${meetings} meetings / ${mins}m)`);
  } else if (meetings >= 4 || mins >= 210) {
    score += 0.15;
    drivers.push(`dense calendar (${meetings} meetings)`);
  }

  const overdue = input.overdueCommitments ?? 0;
  if (overdue >= 3) {
    score += 0.25;
    drivers.push(`${overdue} overdue commitments`);
  } else if (overdue >= 1) {
    score += 0.12;
    drivers.push(`${overdue} overdue commitment`);
  }

  const priorities = input.activePriorities ?? 0;
  if (priorities >= 5) {
    score += 0.15;
    drivers.push(`${priorities} competing priorities`);
  }

  const bounded = Number(Math.min(1, score).toFixed(2));
  const severity: OverloadSeverity =
    bounded >= 0.8 ? 'critical' : bounded >= 0.55 ? 'elevated' : 'low';

  const recommendedAction =
    severity === 'critical'
      ? 'Propose blocking a 45-minute recovery buffer today and moving non-urgent meetings or commitments.'
      : severity === 'elevated'
        ? 'Offer a 20-minute decompression break and help pick just one priority to finish today.'
        : null;

  return { severity, score: bounded, drivers, recommendedAction };
}
