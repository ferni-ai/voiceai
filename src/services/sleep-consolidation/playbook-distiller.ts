/**
 * Sleep-Time Hippocampal Consolidation & Procedural Playbook Distiller.
 *
 * Replays recent multi-turn episodes offline during idle/sleep windows:
 * 1. Scores each episode through the surprise gate to drop routine noise.
 * 2. Compiles repeated successful trajectories into versioned Personal Playbooks
 *    (compiled procedural memory: trigger -> ordered steps -> preferred tone).
 * 3. Extracts failure-mode caution lessons and counterfactual trajectory
 *    corrections (for low-uplift, barge-in, or alliance-rupture turns).
 * 4. Produces a compact predictive brief and style-feedback deltas for the next day.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/sleep-consolidation/playbook-distiller
 */

import { evaluateSurpriseGate, type BeliefExpectation } from './surprise-gate.js';

export interface ConsolidationEpisode {
  readonly id: string;
  readonly triggerKey: string;
  readonly triggerLabel: string;
  readonly steps: readonly string[];
  readonly toneUsed: string;
  /** Realized downstream outcome in [-1, 1]. */
  readonly outcome: number;
  readonly observedDist: Readonly<Record<string, number>>;
  readonly observedValue?: number;
  readonly explicitImportance?: number;
  readonly timestampMs: number;
  /** Optional trajectory-repair signals from live turns (STT). */
  readonly bargeIn?: boolean;
  readonly ruptureDetected?: boolean;
  readonly highStress?: boolean;
}

interface PersonalPlaybook {
  readonly playbookId: string;
  readonly triggerKey: string;
  readonly triggerLabel: string;
  readonly steps: readonly string[];
  readonly preferredTone: string;
  readonly successRate: number;
  readonly meanOutcome: number;
  readonly sampleCount: number;
}

interface FailureCautionLesson {
  readonly triggerKey: string;
  readonly triggerLabel: string;
  readonly avoidTone: string;
  readonly recommendedTone: string;
  readonly counterfactualRule: string;
  readonly confidence: number;
  readonly meanOutcome: number;
  readonly occurrences: number;
  readonly lesson: string;
}

interface SleepConsolidationResult {
  readonly replayedCount: number;
  readonly skippedRoutineCount: number;
  readonly highSurpriseIds: readonly string[];
  readonly distilledPlaybooks: readonly PersonalPlaybook[];
  readonly cautionLessons: readonly FailureCautionLesson[];
  readonly styleFeedback: Readonly<Record<string, number>>;
  readonly nextDayBrief: readonly string[];
}

function canonicalTrigger(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_');
}

function pickBestRepresentative(episodes: readonly ConsolidationEpisode[]): ConsolidationEpisode {
  return episodes
    .slice()
    .sort((a, b) => b.outcome - a.outcome || b.timestampMs - a.timestampMs)[0]!;
}

function clamp(val: number, min: number, max: number): number {
  return Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;
}

function buildCounterfactualFailureLesson(
  triggerKey: string,
  failures: readonly ConsolidationEpisode[]
): { lesson: FailureCautionLesson; avoidedDelta: number; recommendedDelta: number } {
  const worst = failures.slice().sort((a, b) => a.outcome - b.outcome)[0]!;
  const meanFail = failures.reduce((sum, e) => sum + e.outcome, 0) / failures.length;
  const hasRupture = failures.some((e) => e.ruptureDetected === true);
  const hasBargeIn = failures.some((e) => e.bargeIn === true);
  const hasHighStress = failures.some((e) => e.highStress === true);

  let recommendedTone: string;
  let counterfactualRule: string;
  let cautionText: string;

  if (hasRupture) {
    recommendedTone = 'warm_validation';
    counterfactualRule = `When ${worst.triggerLabel} comes up, acknowledge how it landed and ask before offering any advice.`;
    cautionText = `During ${worst.triggerLabel}, do not push advice if the caller pulls back; repair warmth first.`;
  } else if (hasBargeIn && hasHighStress) {
    recommendedTone = 'intentional_silence';
    counterfactualRule = `Keep replies under two short sentences during ${worst.triggerLabel} and leave breathing room.`;
    cautionText = `Avoid stacking suggestions during ${worst.triggerLabel} when stress is high.`;
  } else if (hasBargeIn) {
    recommendedTone = 'socratic_question';
    counterfactualRule = `During ${worst.triggerLabel}, ask one brief open question instead of giving a long explanation.`;
    cautionText = `Keep turns concise during ${worst.triggerLabel} so the caller stays in the lead.`;
  } else if (hasHighStress) {
    recommendedTone = 'warm_validation';
    counterfactualRule = `Lead with calm validation during ${worst.triggerLabel} before suggesting a small step.`;
    cautionText = `Do not open with a heavy checklist during ${worst.triggerLabel} when load is elevated.`;
  } else {
    recommendedTone =
      worst.toneUsed === 'direct_reframe'
        ? 'socratic_question'
        : worst.toneUsed === 'socratic_question'
          ? 'direct_reframe'
          : 'micro_action';
    counterfactualRule = `During ${worst.triggerLabel}, shift from ${worst.toneUsed.replace(/_/g, ' ')} to ${recommendedTone.replace(/_/g, ' ')}.`;
    cautionText = `When handling ${worst.triggerLabel}, avoid the ${worst.toneUsed} framing.`;
  }

  const severity = clamp(
    Math.max(0, -meanFail) * 0.55 + (hasBargeIn ? 0.25 : 0) + (hasRupture ? 0.35 : 0),
    0.2,
    1
  );
  const confidence = Number(clamp(0.62 + 0.3 * severity, 0.62, 0.92).toFixed(4));
  const avoidedDelta = -Number((0.2 + 0.25 * severity).toFixed(4));
  const recommendedDelta = Number((0.18 + 0.22 * severity).toFixed(4));

  return {
    lesson: {
      triggerKey,
      triggerLabel: worst.triggerLabel,
      avoidTone: worst.toneUsed,
      recommendedTone,
      counterfactualRule: counterfactualRule.slice(0, 240),
      confidence,
      meanOutcome: Number(meanFail.toFixed(4)),
      occurrences: failures.length,
      lesson: cautionText.slice(0, 240),
    },
    avoidedDelta,
    recommendedDelta,
  };
}

/**
 * Executes an offline sleep-time consolidation pass over raw episodic traces.
 */
export function runSleepTimeConsolidation(
  episodes: readonly ConsolidationEpisode[],
  prior: BeliefExpectation,
  options: { readonly minPlaybookSupport?: number } = {}
): SleepConsolidationResult {
  const minSupport = Math.max(2, Math.min(10, options.minPlaybookSupport ?? 2));
  let skippedRoutineCount = 0;
  const highSurpriseIds: string[] = [];
  const byTrigger = new Map<string, ConsolidationEpisode[]>();

  for (const ep of episodes) {
    const hasRepairSignal = ep.bargeIn === true || ep.ruptureDetected === true;
    const gate = evaluateSurpriseGate(prior, {
      observedDist: ep.observedDist,
      observedValue: ep.observedValue,
      explicitImportance: ep.explicitImportance,
    });
    if (gate.action === 'skip_routine' && Math.abs(ep.outcome) < 0.35 && !hasRepairSignal) {
      skippedRoutineCount += 1;
      continue;
    }
    if (gate.action === 'deep_encode') {
      highSurpriseIds.push(ep.id);
    }
    const key = canonicalTrigger(ep.triggerKey);
    if (!key) continue;
    const list = byTrigger.get(key) ?? [];
    list.push(ep);
    byTrigger.set(key, list);
  }

  const distilledPlaybooks: PersonalPlaybook[] = [];
  const cautionLessons: FailureCautionLesson[] = [];
  const deltaSum: Record<string, number> = Object.create(null);
  const deltaCount: Record<string, number> = Object.create(null);

  const addDelta = (tone: string, delta: number): void => {
    deltaSum[tone] = (deltaSum[tone] ?? 0) + delta;
    deltaCount[tone] = (deltaCount[tone] ?? 0) + 1;
  };

  for (const [triggerKey, group] of byTrigger.entries()) {
    const successes = group.filter((e) => e.outcome >= 0.35 && !e.bargeIn && !e.ruptureDetected);
    const failures = group.filter(
      (e) => e.outcome <= -0.35 || e.bargeIn === true || e.ruptureDetected === true
    );

    if (successes.length >= minSupport) {
      const best = pickBestRepresentative(successes);
      const meanOutcome = successes.reduce((sum, e) => sum + e.outcome, 0) / successes.length;
      const successRate = successes.length / group.length;
      distilledPlaybooks.push({
        playbookId: `pb_${triggerKey}`,
        triggerKey,
        triggerLabel: best.triggerLabel,
        steps: [...best.steps],
        preferredTone: best.toneUsed,
        successRate: Number(successRate.toFixed(4)),
        meanOutcome: Number(meanOutcome.toFixed(4)),
        sampleCount: successes.length,
      });
    }

    if (failures.length >= 1) {
      const { lesson, avoidedDelta, recommendedDelta } = buildCounterfactualFailureLesson(
        triggerKey,
        failures
      );
      cautionLessons.push(lesson);
      addDelta(lesson.avoidTone, avoidedDelta);
      addDelta(lesson.recommendedTone, recommendedDelta);
    }
  }

  distilledPlaybooks.sort((a, b) => b.meanOutcome - a.meanOutcome || b.sampleCount - a.sampleCount);
  cautionLessons.sort((a, b) => a.meanOutcome - b.meanOutcome);

  const styleFeedback: Record<string, number> = {};
  for (const tone of Object.keys(deltaSum)) {
    const count = deltaCount[tone] ?? 0;
    if (count > 0) {
      styleFeedback[tone] = Number(clamp((deltaSum[tone] ?? 0) / count, -1, 1).toFixed(4));
    }
  }

  const nextDayBrief: string[] = [];
  if (highSurpriseIds.length > 0) {
    nextDayBrief.push(
      `Captured ${highSurpriseIds.length} high-surprise shift${highSurpriseIds.length === 1 ? '' : 's'} for follow-up.`
    );
  }
  for (const pb of distilledPlaybooks.slice(0, 3)) {
    nextDayBrief.push(
      `Playbook ready for ${pb.triggerLabel}: ${pb.steps.join(' then ')} (${pb.preferredTone}).`
    );
  }
  for (const caution of cautionLessons.slice(0, 2)) {
    nextDayBrief.push(caution.lesson);
  }

  return {
    replayedCount: episodes.length,
    skippedRoutineCount,
    highSurpriseIds,
    distilledPlaybooks,
    cautionLessons,
    styleFeedback,
    nextDayBrief,
  };
}
