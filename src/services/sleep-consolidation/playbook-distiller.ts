/**
 * Sleep-Time Hippocampal Consolidation & Procedural Playbook Distiller.
 *
 * Replays recent multi-turn episodes offline during idle/sleep windows:
 * 1. Scores each episode through the surprise gate to drop routine noise.
 * 2. Compiles repeated successful trajectories into versioned Personal Playbooks
 *    (compiled procedural memory: trigger -> ordered steps -> preferred tone).
 * 3. Extracts failure-mode caution lessons from negative outcomes.
 * 4. Produces a compact predictive brief for the next day.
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

  // Group all episodes by canonical trigger for procedural distillation.
  const byTrigger = new Map<string, ConsolidationEpisode[]>();

  for (const ep of episodes) {
    const gate = evaluateSurpriseGate(prior, {
      observedDist: ep.observedDist,
      observedValue: ep.observedValue,
      explicitImportance: ep.explicitImportance,
    });
    if (gate.action === 'skip_routine' && Math.abs(ep.outcome) < 0.35) {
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

  for (const [triggerKey, group] of byTrigger.entries()) {
    const successes = group.filter((e) => e.outcome >= 0.35);
    const failures = group.filter((e) => e.outcome <= -0.35);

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
      const worst = failures.slice().sort((a, b) => a.outcome - b.outcome)[0]!;
      const meanFail = failures.reduce((sum, e) => sum + e.outcome, 0) / failures.length;
      cautionLessons.push({
        triggerKey,
        triggerLabel: worst.triggerLabel,
        avoidTone: worst.toneUsed,
        meanOutcome: Number(meanFail.toFixed(4)),
        occurrences: failures.length,
        lesson: `When handling ${worst.triggerLabel}, avoid the ${worst.toneUsed} framing.`,
      });
    }
  }

  distilledPlaybooks.sort((a, b) => b.meanOutcome - a.meanOutcome || b.sampleCount - a.sampleCount);
  cautionLessons.sort((a, b) => a.meanOutcome - b.meanOutcome);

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
    nextDayBrief,
  };
}
