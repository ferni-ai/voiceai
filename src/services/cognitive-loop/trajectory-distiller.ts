/**
 * Sleep-Time Self-Critique Trajectory Distiller (STT)
 *
 * Replays the day's low-uplift, interrupted (barge-in), or alliance-rupture
 * turns overnight and reconstructs counterfactual golden trajectories:
 * - Synthesizes concrete Personal Playbook rules (`stt-<traceId>`)
 * - Synthesizes targeted cautions so the same friction does not repeat
 * - Computes bounded style-uplift adjustments shifting weight away from the
 *   failed style and toward the repaired counterfactual style.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/cognitive-loop/trajectory-distiller
 */

import type { CoachingStyleArm, CognitivePlaybookEntry } from './cognitive-store.js';

export interface LowUpliftTurnTrace {
  id: string;
  trigger: string;
  styleUsed: CoachingStyleArm;
  /** Observed coaching uplift delta in [-1, 1]. */
  upliftDelta: number;
  /** True if the caller interrupted / barged in during this turn. */
  bargeIn: boolean;
  /** True if an alliance micro-rupture was detected on this turn. */
  ruptureDetected: boolean;
  /** True if the caller was carrying high stress / cognitive load. */
  highStress: boolean;
}

interface GoldenTrajectoryCorrection {
  traceId: string;
  trigger: string;
  avoidedStyle: CoachingStyleArm;
  recommendedStyle: CoachingStyleArm;
  playbookRule: CognitivePlaybookEntry;
  caution: string;
}

interface TrajectoryDistillationResult {
  corrections: GoldenTrajectoryCorrection[];
  synthesizedPlaybooks: CognitivePlaybookEntry[];
  synthesizedCautions: string[];
  aggregatedStyleFeedback: Partial<Record<CoachingStyleArm, number>>;
  skippedCount: number;
}

function clamp(val: number, min: number, max: number): number {
  return Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function chooseCounterfactualStyle(trace: LowUpliftTurnTrace): {
  recommendedStyle: CoachingStyleArm;
  rule: string;
  caution: string;
} {
  const cleanTrigger = trace.trigger.trim().slice(0, 100);
  if (trace.ruptureDetected) {
    return {
      recommendedStyle: 'warm_validation',
      rule: `When ${cleanTrigger} comes up, acknowledge how it landed and ask before offering any advice.`,
      caution: `During ${cleanTrigger}, do not push advice if the caller pulls back; repair warmth first.`,
    };
  }
  if (trace.bargeIn && trace.highStress) {
    return {
      recommendedStyle: 'intentional_silence',
      rule: `Keep replies under two short sentences during ${cleanTrigger} and leave breathing room.`,
      caution: `Avoid stacking suggestions during ${cleanTrigger} when stress is high.`,
    };
  }
  if (trace.bargeIn) {
    return {
      recommendedStyle: 'socratic_question',
      rule: `During ${cleanTrigger}, ask one brief open question instead of giving a long explanation.`,
      caution: `Keep turns concise during ${cleanTrigger} so the caller stays in the lead.`,
    };
  }
  if (trace.highStress) {
    return {
      recommendedStyle: 'warm_validation',
      rule: `Lead with calm validation during ${cleanTrigger} before suggesting a small step.`,
      caution: `Do not open with a heavy checklist during ${cleanTrigger} when load is elevated.`,
    };
  }

  const alternate: CoachingStyleArm =
    trace.styleUsed === 'direct_reframe'
      ? 'socratic_question'
      : trace.styleUsed === 'socratic_question'
        ? 'direct_reframe'
        : 'micro_action';

  return {
    recommendedStyle: alternate,
    rule: `During ${cleanTrigger}, shift from ${trace.styleUsed.replace(/_/g, ' ')} to ${alternate.replace(/_/g, ' ')}.`,
    caution: `Avoid repeating ${trace.styleUsed.replace(/_/g, ' ')} during ${cleanTrigger} when energy is flat.`,
  };
}

/**
 * Distills overnight golden trajectory playbooks, cautions, and style-uplift
 * adjustments from low-uplift, interrupted, or rupture turns.
 */
export function distillGoldenTrajectories(
  traces: LowUpliftTurnTrace[]
): TrajectoryDistillationResult {
  const corrections: GoldenTrajectoryCorrection[] = [];
  const synthesizedPlaybooks: CognitivePlaybookEntry[] = [];
  const synthesizedCautions: string[] = [];
  const deltaSum: Partial<Record<CoachingStyleArm, number>> = {};
  const deltaCount: Partial<Record<CoachingStyleArm, number>> = {};
  let skippedCount = 0;

  const addDelta = (arm: CoachingStyleArm, delta: number) => {
    deltaSum[arm] = (deltaSum[arm] ?? 0) + delta;
    deltaCount[arm] = (deltaCount[arm] ?? 0) + 1;
  };

  for (const trace of traces.slice(0, 16)) {
    const uplift = clamp(trace.upliftDelta, -1, 1);
    const needsRepair = uplift <= -0.15 || trace.bargeIn || trace.ruptureDetected;
    if (!needsRepair || !trace.trigger.trim()) {
      skippedCount += 1;
      continue;
    }

    const { recommendedStyle, rule, caution } = chooseCounterfactualStyle(trace);
    const severity = clamp(
      Math.max(0, -uplift) * 0.55 + (trace.bargeIn ? 0.25 : 0) + (trace.ruptureDetected ? 0.35 : 0),
      0.2,
      1
    );
    const confidence = round4(clamp(0.62 + 0.3 * severity, 0.62, 0.92));
    const playbookRule: CognitivePlaybookEntry = {
      id: `stt-${trace.id.trim().slice(0, 48)}`,
      trigger: trace.trigger.trim().slice(0, 120),
      rule: rule.slice(0, 240),
      confidence,
    };

    corrections.push({
      traceId: trace.id,
      trigger: playbookRule.trigger,
      avoidedStyle: trace.styleUsed,
      recommendedStyle,
      playbookRule,
      caution: caution.slice(0, 240),
    });
    synthesizedPlaybooks.push(playbookRule);
    synthesizedCautions.push(caution.slice(0, 240));

    addDelta(trace.styleUsed, -round4(0.2 + 0.25 * severity));
    addDelta(recommendedStyle, round4(0.18 + 0.22 * severity));
  }

  const aggregatedStyleFeedback: Partial<Record<CoachingStyleArm, number>> = {};
  for (const arm of Object.keys(deltaSum) as CoachingStyleArm[]) {
    const count = deltaCount[arm] ?? 0;
    if (count > 0) {
      aggregatedStyleFeedback[arm] = round4(clamp((deltaSum[arm] ?? 0) / count, -1, 1));
    }
  }

  return {
    corrections,
    synthesizedPlaybooks,
    synthesizedCautions: [...new Set(synthesizedCautions)],
    aggregatedStyleFeedback,
    skippedCount,
  };
}
