/**
 * Human-Agency & Real-World Thriving Index
 *
 * Optimizes coaching for genuine human flourishing rather than engagement time:
 * rewards independent decisions, offline follow-through, calm energy, and real
 * human-to-human connection while explicitly penalizing reassurance loops and
 * routine decision outsourcing to the AI.
 *
 * @module services/mccl-agency/human-agency-index
 */

export interface HumanAgencySignals {
  /** Decisions the user made and carried out independently in the window. */
  independentDecisionsCount: number;
  /** Fraction of commitments completed offline in [0, 1]. */
  realWorldFollowThroughRate: number;
  /** Subjective or physiological calm-energy score in [0, 1]. */
  calmEnergyScore: number;
  /** Share of meaningful social moments with real humans in [0, 1]. */
  humanConnectionRatio: number;
  /** Count of repetitive reassurance-seeking loops on the same choice. */
  reassuranceLoopCount: number;
  /** Share of routine choices deferred to the AI in [0, 1]. */
  unsolicitedCheckInDependency: number;
  /** Observation window length in days (default 14). */
  windowDays?: number;
}

export interface HumanAgencyReport {
  thrivingScore: number;
  agencyScore: number;
  dependencyRisk: number;
  agencyStatus: 'thriving' | 'watch_dependency' | 'rebalance_needed';
  coachingDirective: string;
  componentBreakdown: {
    autonomy: number;
    followThrough: number;
    calmEnergy: number;
    humanConnection: number;
    dependencyPenalty: number;
  };
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

/**
 * Computes the Human-Agency & Real-World Thriving Index and returns a gentle
 * coaching directive when dependency signals begin to creep upward.
 */
export function evaluateHumanAgency(signals: HumanAgencySignals): HumanAgencyReport {
  const windowDays = clamp(signals.windowDays ?? 14, 1, 365);
  const independentCount = Math.max(
    0,
    Number.isFinite(signals.independentDecisionsCount) ? signals.independentDecisionsCount : 0
  );
  const reassuranceLoops = Math.max(
    0,
    Number.isFinite(signals.reassuranceLoopCount) ? signals.reassuranceLoopCount : 0
  );

  // Smoothly saturates toward 1 as independent decisions keep pace with the window
  const autonomyScale = Math.max(3, windowDays * 0.35);
  const autonomy = clamp(1 - Math.exp(-independentCount / autonomyScale), 0, 1);
  const followThrough = clamp(signals.realWorldFollowThroughRate, 0, 1);
  const calmEnergy = clamp(signals.calmEnergyScore, 0, 1);
  const humanConnection = clamp(signals.humanConnectionRatio, 0, 1);

  const loopPressure = clamp(1 - Math.exp(-reassuranceLoops / 4), 0, 1);
  const checkInDependence = clamp(signals.unsolicitedCheckInDependency, 0, 1);
  const dependencyRisk = clamp(0.55 * loopPressure + 0.45 * checkInDependence, 0, 1);

  const agencyScore = clamp(
    0.45 * autonomy + 0.35 * followThrough + 0.2 * (1 - dependencyRisk),
    0,
    1
  );

  const rawThriving =
    0.3 * autonomy + 0.28 * followThrough + 0.2 * calmEnergy + 0.22 * humanConnection;
  const dependencyPenalty = 0.45 * dependencyRisk;
  const thrivingScore = clamp(rawThriving - dependencyPenalty, 0, 1);

  let agencyStatus: HumanAgencyReport['agencyStatus'];
  let coachingDirective: string;

  if (dependencyRisk >= 0.55 || thrivingScore < 0.42) {
    agencyStatus = 'rebalance_needed';
    coachingDirective =
      'Step back from giving another checklist. Invite the user to trust their own call on the next decision and encourage talking it through with a trusted person in their life.';
  } else if (dependencyRisk >= 0.32 || thrivingScore < 0.68) {
    agencyStatus = 'watch_dependency';
    coachingDirective =
      'Ask for their own instinct before offering options, keep guidance brief, and reinforce one small offline step they can own solo.';
  } else {
    agencyStatus = 'thriving';
    coachingDirective =
      'Stay light-touch, acknowledge their offline momentum, and avoid adding extra check-ins when they are already moving well on their own.';
  }

  return {
    thrivingScore: round4(thrivingScore),
    agencyScore: round4(agencyScore),
    dependencyRisk: round4(dependencyRisk),
    agencyStatus,
    coachingDirective,
    componentBreakdown: {
      autonomy: round4(autonomy),
      followThrough: round4(followThrough),
      calmEnergy: round4(calmEnergy),
      humanConnection: round4(humanConnection),
      dependencyPenalty: round4(dependencyPenalty),
    },
  };
}
