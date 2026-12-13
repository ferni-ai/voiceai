/**
 * Receptivity-Gated Active Epistemic Curiosity Engine (PR 5.2).
 *
 * Identifies high-Value-of-Information (`VoI`) knowledge gaps across:
 * 1. Stale or low-confidence high-centrality entities
 * 2. Open causal forks / unverified hypothesized links
 * 3. Unverified BDI Goal–Value–Action drift candidates
 *
 * Enforces strict fail-closed receptivity, budget, cooldown, avoidance, and safety
 * gates (suppresses curiosity when `receptivity < threshold`, `resistance` / `distress`
 * / `crisis` / `minor` hold is active, or question budget/cooldown is exhausted — zero
 * interrogation spam!). Flag-gated by `ACTIVE_CURIOSITY` (zero work when off).
 *
 * @module intelligence/reasoning/epistemic-curiosity
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CoachingState } from './coaching-state-tracker.js';
import {
  activeCuriosityEnabled,
  clamp01,
  round4,
  type ReasoningGuidanceNote,
  type ReasoningSafetyContext,
  type ReasoningSensitivityTier,
} from './types.js';

const log = createLogger({ module: 'reasoning-curiosity' });

export const DEFAULT_RECEPTIVITY_THRESHOLD = 0.55;
export const DEFAULT_RESISTANCE_CEILING = 0.55;
export const DEFAULT_DISTRESS_CEILING = 0.65;
export const DEFAULT_MAX_QUESTIONS_PER_CALL = 1;
export const DEFAULT_MIN_TURNS_BETWEEN_QUESTIONS = 4;

const MS_PER_DAY = 86_400_000;
const BLOCKED_TIERS = new Set<ReasoningSensitivityTier>([
  'let_them_lead',
  'crisis_locked',
  'minor_held',
]);

export type CuriosityGapKind =
  'stale_or_uncertain_entity' | 'open_causal_fork' | 'unverified_bdi_drift';

export type CuriositySuppressionReason =
  | 'flag_disabled'
  | 'crisis_active'
  | 'minor_hold_active'
  | 'high_distress'
  | 'high_resistance'
  | 'low_receptivity'
  | 'call_budget_exhausted'
  | 'turn_cooldown_active'
  | 'no_eligible_candidates';

export interface CuriosityGapCandidate {
  readonly targetId: string;
  readonly kind: CuriosityGapKind;
  readonly topicSlug?: string;
  /** High-centrality / attention weight in [0, 1]. */
  readonly salience: number;
  /** Epistemic belief variance in [0, 0.25]. */
  readonly variance: number;
  /** Fraction of critical slots missing in [0, 1]. */
  readonly missingSlotRatio: number;
  /** Unresolved contradiction, fork ambiguity, or BDI drift strength in [0, 1]. */
  readonly ambiguityOrDrift: number;
  /** Optional ISO timestamp of last activation/confirmation for staleness boost. */
  readonly lastConfirmedAt?: string | null;
  readonly sensitivity: ReasoningSensitivityTier;
  readonly callerAvoided?: boolean;
  readonly forgottenAt: string | null;
  /** Gentle, non-interrogative friend-like prompt candidate (<= 160 chars). */
  readonly gentleQuestion: string;
}

export interface RankedCuriosityQuestion {
  readonly targetId: string;
  readonly kind: CuriosityGapKind;
  readonly voiScore: number;
  readonly gentleQuestion: string;
}

export interface EpistemicCuriosityInput {
  readonly candidates: readonly CuriosityGapCandidate[];
  readonly coachingState: Pick<
    CoachingState,
    'receptivity' | 'resistance' | 'turnsSinceLastQuestion' | 'safetySuppressed'
  >;
  readonly safety?: ReasoningSafetyContext;
  readonly questionsAskedThisCall: number;
  readonly receptivityThreshold?: number;
  readonly maxQuestionsPerCall?: number;
  readonly minTurnsBetweenQuestions?: number;
  readonly nowIso?: string;
  readonly env?: Env;
}

export interface EpistemicCuriosityDecision {
  readonly enabled: boolean;
  readonly suppressed: boolean;
  readonly suppressionReason: CuriositySuppressionReason | null;
  readonly selected: RankedCuriosityQuestion | null;
  readonly ranked: readonly RankedCuriosityQuestion[];
  readonly filteredCandidateCount: number;
}

/**
 * Computes bounded `[0, 1]` Value of Information (`VoI`) score per spec Section 6.4:
 * `salience * (0.5 * (variance / 0.25) + 0.3 * missingSlots + 0.2 * ambiguityOrDrift)`
 * with a gentle staleness multiplier for aged high-salience entities.
 */
export function scoreKnowledgeGapVoI(candidate: CuriosityGapCandidate, nowMs: number): number {
  const salience = clamp01(candidate.salience);
  const normalizedVariance = clamp01(candidate.variance / 0.25);
  const missingSlots = clamp01(candidate.missingSlotRatio);
  const ambiguity = clamp01(candidate.ambiguityOrDrift);

  let stalenessFactor = 1;
  if (candidate.lastConfirmedAt) {
    const parsed = Date.parse(candidate.lastConfirmedAt);
    if (!Number.isNaN(parsed)) {
      const daysOld = Math.max(0, (nowMs - parsed) / MS_PER_DAY);
      stalenessFactor = 1 + Math.min(0.2, (daysOld / 60) * 0.2);
    }
  }

  const raw =
    salience * (0.5 * normalizedVariance + 0.3 * missingSlots + 0.2 * ambiguity) * stalenessFactor;
  return round4(clamp01(raw));
}

function checkGateSuppression(input: EpistemicCuriosityInput): CuriositySuppressionReason | null {
  if (input.safety?.crisisActive) return 'crisis_active';
  if (input.safety?.minorHoldActive || input.coachingState.safetySuppressed) {
    return 'minor_hold_active';
  }
  if ((input.safety?.distressLevel ?? 0) >= DEFAULT_DISTRESS_CEILING) return 'high_distress';
  if (input.coachingState.resistance >= DEFAULT_RESISTANCE_CEILING) return 'high_resistance';

  const threshold = clamp01(input.receptivityThreshold ?? DEFAULT_RECEPTIVITY_THRESHOLD);
  if (input.coachingState.receptivity < threshold) return 'low_receptivity';

  const maxPerCall = Math.max(
    0,
    Math.floor(input.maxQuestionsPerCall ?? DEFAULT_MAX_QUESTIONS_PER_CALL)
  );
  if (input.questionsAskedThisCall >= maxPerCall) return 'call_budget_exhausted';

  const cooldown = Math.max(
    0,
    Math.floor(input.minTurnsBetweenQuestions ?? DEFAULT_MIN_TURNS_BETWEEN_QUESTIONS)
  );
  if (input.coachingState.turnsSinceLastQuestion < cooldown) return 'turn_cooldown_active';

  return null;
}

/** Evaluates and ranks high-VoI curiosity gaps under strict receptivity & safety gates. */
export function evaluateEpistemicCuriosity(
  input: EpistemicCuriosityInput
): EpistemicCuriosityDecision {
  if (!activeCuriosityEnabled(input.env)) {
    return {
      enabled: false,
      suppressed: true,
      suppressionReason: 'flag_disabled',
      selected: null,
      ranked: [],
      filteredCandidateCount: 0,
    };
  }

  const gateReason = checkGateSuppression(input);
  if (gateReason !== null) {
    log.info(
      {
        candidateCount: input.candidates.length,
        suppressed: true,
        suppressionReason: gateReason,
      },
      'CURIOSITY_SUPPRESSED'
    );
    return {
      enabled: true,
      suppressed: true,
      suppressionReason: gateReason,
      selected: null,
      ranked: [],
      filteredCandidateCount: 0,
    };
  }

  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const avoidedTopics = new Set(
    (input.safety?.callerAvoidedTopics ?? []).map((t) => t.trim().toLowerCase())
  );

  const ranked: RankedCuriosityQuestion[] = [];
  let filteredCandidateCount = 0;

  for (const c of input.candidates) {
    const topicAvoided =
      c.callerAvoided === true ||
      (c.topicSlug !== undefined && avoidedTopics.has(c.topicSlug.trim().toLowerCase()));
    const question = c.gentleQuestion.replace(/\s+/g, ' ').trim();
    if (
      c.forgottenAt !== null ||
      BLOCKED_TIERS.has(c.sensitivity) ||
      topicAvoided ||
      !question ||
      question.length > 160
    ) {
      filteredCandidateCount++;
      continue;
    }

    const voiScore = scoreKnowledgeGapVoI(c, nowMs);
    if (voiScore <= 0) {
      filteredCandidateCount++;
      continue;
    }
    ranked.push({
      targetId: c.targetId,
      kind: c.kind,
      voiScore,
      gentleQuestion: question,
    });
  }

  ranked.sort((a, b) => b.voiScore - a.voiScore || a.targetId.localeCompare(b.targetId));
  const selected = ranked[0] ?? null;
  const suppressed = selected === null;
  const suppressionReason = suppressed ? 'no_eligible_candidates' : null;

  log.info(
    {
      candidateCount: input.candidates.length,
      eligibleCount: ranked.length,
      filteredCandidateCount,
      suppressed,
      suppressionReason,
      topTargetId: selected?.targetId ?? null,
      topVoI: selected?.voiScore ?? 0,
    },
    'CURIOSITY_EVALUATED'
  );

  return {
    enabled: true,
    suppressed,
    suppressionReason,
    selected,
    ranked,
    filteredCandidateCount,
  };
}

/** Converts a selected curiosity decision into a low-priority `style` guidance note, or `null`. */
export function toCuriosityGuidanceNote(
  decision: EpistemicCuriosityDecision,
  env: Env = process.env
): ReasoningGuidanceNote | null {
  if (!activeCuriosityEnabled(env) || decision.suppressed || !decision.selected) return null;
  return {
    id: `curiosity:${decision.selected.targetId}`,
    kind: 'style',
    source: 'epistemic-curiosity.ts',
    text: `Only if it fits naturally, ask one gentle question: ${decision.selected.gentleQuestion}`,
    axes: { 'ask-a-question': 1 },
  };
}
