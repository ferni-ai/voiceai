/**
 * Public API for Wave 5 Superintelligence Reasoning (PR 5.2):
 * - Personal Causal Graph & 3-hop REMI-style counterfactual reasoner (`ONTOLOGY_CAUSAL_BDI`)
 * - BDI Goal-Value-Action Drift Detector (`ONTOLOGY_CAUSAL_BDI`)
 * - Coaching State Tracker & live director/coach guidance hook (`COACHING_STATE_TRACKER`)
 * - Receptivity-Gated Active Epistemic Curiosity engine (`ACTIVE_CURIOSITY`)
 *
 * Pure L3:understanding domain & use-case barrel: zero Firestore imports.
 *
 * @module intelligence/reasoning
 */

import type { Env } from '../../config/env-flag.js';
import { emitCoachingGuidance, type CoachingState } from './coaching-state-tracker.js';
import { toCuriosityGuidanceNote, type EpistemicCuriosityDecision } from './epistemic-curiosity.js';
import type { ReasoningGuidanceNote, ReasoningSafetyContext } from './types.js';

export {
  activeCuriosityEnabled,
  causalBdiEnabled,
  coachingStateTrackerEnabled,
  type CausalEdgeRecord,
  type CausalHyperedgeRecord,
  type HyperedgeRoleRecord,
  type ReasoningBeliefPosterior,
  type ReasoningEdgeCausalMeta,
  type ReasoningEntityRecord,
  type ReasoningEpistemicState,
  type ReasoningGraphView,
  type ReasoningGuidanceNote,
  type ReasoningSafetyContext,
  type ReasoningSensitivityTier,
  type ReasoningTemporalWindow,
  type ReasoningTopicRecord,
} from './types.js';

export {
  HOP_CONFIDENCE_DECAY,
  MAX_CAUSAL_HOPS,
  MAX_TRAVERSAL_PATHS,
  isActiveCausalEdge,
  isActiveCausalHyperedge,
  simulateCounterfactual,
  traverseCausalGraph,
  type CausalDirection,
  type CausalPath,
  type CausalPathStep,
  type CausalTraversalInput,
  type CausalTraversalResult,
  type CounterfactualEffect,
  type CounterfactualSimulationInput,
  type CounterfactualSimulationResult,
  type ModifiableLever,
} from './causal-reasoner.js';

export {
  DEFAULT_DRIFT_THRESHOLD,
  DEFAULT_STALENESS_MAX_DAYS,
  WROSCH_DISENGAGEMENT_DAYS,
  detectBdiDrift,
  type BdiActionObservation,
  type BdiDesireRecord,
  type BdiDriftDetectionInput,
  type BdiDriftDetectionResult,
  type BdiDriftInsight,
  type DesireKind,
  type DriftPosture,
} from './bdi-drift-detector.js';

export {
  buildCoachingGuidanceNote,
  createInitialCoachingState,
  emitCoachingGuidance,
  updateCoachingState,
  type CoachingGuidanceHint,
  type CoachingGuidanceHintCode,
  type CoachingStage,
  type CoachingState,
  type CoachingTurnSignals,
} from './coaching-state-tracker.js';

export {
  DEFAULT_DISTRESS_CEILING,
  DEFAULT_MAX_QUESTIONS_PER_CALL,
  DEFAULT_MIN_TURNS_BETWEEN_QUESTIONS,
  DEFAULT_RECEPTIVITY_THRESHOLD,
  DEFAULT_RESISTANCE_CEILING,
  evaluateEpistemicCuriosity,
  scoreKnowledgeGapVoI,
  toCuriosityGuidanceNote,
  type CuriosityGapCandidate,
  type CuriosityGapKind,
  type CuriositySuppressionReason,
  type EpistemicCuriosityDecision,
  type EpistemicCuriosityInput,
  type RankedCuriosityQuestion,
} from './epistemic-curiosity.js';

/** Optional live reasoning context passed into `assembleContextPacket`. */
export interface LiveReasoningGuidanceInput {
  readonly coachingState?: CoachingState;
  readonly safety?: ReasoningSafetyContext;
  readonly curiosityDecision?: EpistemicCuriosityDecision;
  readonly env?: Env;
}

/**
 * Flag-gated live director/coach guidance hook.
 * Returns `[]` (strict no-op) when both `COACHING_STATE_TRACKER` and `ACTIVE_CURIOSITY`
 * are off, keeping live context-packet output byte-identical.
 */
export function buildLiveReasoningGuidanceNotes(
  input: LiveReasoningGuidanceInput | undefined
): readonly ReasoningGuidanceNote[] {
  if (!input) return [];
  const notes: ReasoningGuidanceNote[] = [];
  let suppressCuriosity = Boolean(
    input.safety?.crisisActive ||
    input.safety?.minorHoldActive ||
    input.coachingState?.safetySuppressed
  );
  if (input.coachingState) {
    const hint = emitCoachingGuidance(input.coachingState, input.safety, input.env);
    if (hint) {
      if (hint.suppressCuriosity) suppressCuriosity = true;
      notes.push({
        id: `cst:${hint.code}`,
        kind: hint.kind,
        source: 'coaching-state-tracker.ts',
        text: hint.noteText,
        ...(hint.axes ? { axes: hint.axes } : {}),
      });
    }
  }
  if (input.curiosityDecision && !suppressCuriosity) {
    const curiosityNote = toCuriosityGuidanceNote(input.curiosityDecision, input.env);
    if (curiosityNote) notes.push(curiosityNote);
  }
  return notes;
}
