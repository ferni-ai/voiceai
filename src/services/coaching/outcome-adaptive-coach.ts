/**
 * Outcome-Adaptive Coach: learns which coaching moves actually create
 * lasting change for THIS specific human (48h & 30d outcomes), while keeping
 * reflection balance (R:Q >= 2) and human agency intact.
 *
 * @module services/coaching/outcome-adaptive-coach
 */

const COACHING_MOVES = [
  'gentle_reflection',
  'loving_candor',
  'tiny_step',
  'socratic_mirror',
  'celebrate_win',
  'hold_silence',
] as const;

export type CoachingMove = (typeof COACHING_MOVES)[number];

export type MoveOutcome =
  'followed_through' | 'opened_up' | 'shifted_perspective' | 'neutral' | 'resisted' | 'withdrew';

interface MoveStats {
  readonly successes: number;
  readonly failures: number;
}

export interface AdaptiveCoachProfile {
  readonly userId: string;
  readonly moveStats: Readonly<Partial<Record<CoachingMove, MoveStats>>>;
  /** Recent turn counts in the current call to maintain R:Q >= 2. */
  readonly callReflections?: number;
  readonly callQuestions?: number;
}

export interface TurnCoachingState {
  readonly acuteDistress?: boolean;
  readonly crisisRisk?: boolean;
  readonly rationalizingLoop?: boolean;
  readonly sharedWin?: boolean;
  readonly lowEnergy?: boolean;
  readonly relationshipDepth: 'new' | 'building' | 'trusted';
}

export interface CoachingStance {
  readonly primaryMove: CoachingMove;
  readonly candorLevel: 'gentle' | 'balanced' | 'direct';
  readonly preferReflectionOverQuestion: boolean;
  readonly agencyReminder: string;
  readonly promptGuidance: string;
}

const POSITIVE_OUTCOMES: ReadonlySet<MoveOutcome> = new Set([
  'followed_through',
  'opened_up',
  'shifted_perspective',
]);

const NEGATIVE_OUTCOMES: ReadonlySet<MoveOutcome> = new Set(['resisted', 'withdrew']);

/** Bayesian Beta(2, 2) smoothed win rate so sparse users stay sensible at 0.50. */
function moveEffectivenessScore(stats?: MoveStats): number {
  const s = stats?.successes ?? 0;
  const f = stats?.failures ?? 0;
  return (s + 2) / (s + f + 4);
}

/** Pure profile update when a 48h or in-call coaching outcome is observed. */
export function recordCoachingMoveOutcome(
  profile: AdaptiveCoachProfile,
  move: CoachingMove,
  outcome: MoveOutcome
): AdaptiveCoachProfile {
  const prev = profile.moveStats[move] ?? { successes: 0, failures: 0 };
  const next: MoveStats = {
    successes: prev.successes + (POSITIVE_OUTCOMES.has(outcome) ? 1 : 0),
    failures: prev.failures + (NEGATIVE_OUTCOMES.has(outcome) ? 1 : 0),
  };
  return {
    ...profile,
    moveStats: {
      ...profile.moveStats,
      [move]: next,
    },
  };
}

const MOVE_GUIDANCE: Record<CoachingMove, string> = {
  gentle_reflection:
    'Reflect back their exact feeling and tension in plain words before offering anything new.',
  loving_candor:
    'Name the pattern warmly and directly without lecturing. Hold them to what they said matters most.',
  tiny_step: 'Help them pick one tiny, concrete next step they can finish in under five minutes.',
  socratic_mirror:
    'Reflect first, then ask one crisp question that helps them author their own answer.',
  celebrate_win:
    'Pause to genuinely celebrate the concrete progress they made before moving to the next problem.',
  hold_silence: 'Keep your reply short and unhurried so they have room to think and feel.',
};

/**
 * Select the highest-leverage coaching stance for this turn, combining
 * situational safety/fit with per-user empirical effectiveness and R:Q balance.
 */
export function selectCoachingStance(
  profile: AdaptiveCoachProfile,
  state: TurnCoachingState
): CoachingStance {
  const reflections = profile.callReflections ?? 0;
  const questions = profile.callQuestions ?? 0;
  // Target R:Q >= 2 (from coach-metrics.mjs)
  const preferReflectionOverQuestion = questions > 0 && reflections < questions * 2;
  const agencyReminder = 'Support their own judgment and authorship rather than deciding for them.';

  if (state.crisisRisk || state.acuteDistress) {
    return {
      primaryMove: 'gentle_reflection',
      candorLevel: 'gentle',
      preferReflectionOverQuestion: true,
      agencyReminder,
      promptGuidance: MOVE_GUIDANCE.gentle_reflection,
    };
  }

  if (state.sharedWin) {
    return {
      primaryMove: 'celebrate_win',
      candorLevel: 'gentle',
      preferReflectionOverQuestion,
      agencyReminder,
      promptGuidance: MOVE_GUIDANCE.celebrate_win,
    };
  }

  // Candidate pool shaped by context and trust level
  const candidates: CoachingMove[] = state.lowEnergy
    ? ['gentle_reflection', 'hold_silence', 'tiny_step']
    : state.rationalizingLoop && state.relationshipDepth !== 'new'
      ? ['loving_candor', 'socratic_mirror', 'gentle_reflection']
      : ['gentle_reflection', 'socratic_mirror', 'tiny_step', 'loving_candor'];

  const filtered =
    state.relationshipDepth === 'new'
      ? candidates.filter((m) => m !== 'loving_candor')
      : candidates;

  const ranked = [...filtered].sort((a, b) => {
    const scoreA =
      moveEffectivenessScore(profile.moveStats[a]) +
      (preferReflectionOverQuestion && a === 'gentle_reflection' ? 0.12 : 0) +
      (state.rationalizingLoop && a === 'loving_candor' ? 0.15 : 0);
    const scoreB =
      moveEffectivenessScore(profile.moveStats[b]) +
      (preferReflectionOverQuestion && b === 'gentle_reflection' ? 0.12 : 0) +
      (state.rationalizingLoop && b === 'loving_candor' ? 0.15 : 0);
    return scoreB - scoreA;
  });

  const primaryMove = ranked[0] ?? 'gentle_reflection';
  const candorScore = moveEffectivenessScore(profile.moveStats.loving_candor);
  const candorLevel: CoachingStance['candorLevel'] =
    state.relationshipDepth === 'new' || state.lowEnergy
      ? 'gentle'
      : primaryMove === 'loving_candor' && candorScore >= 0.55
        ? 'direct'
        : 'balanced';

  const rqNote = preferReflectionOverQuestion
    ? ' End with a reflection instead of a question on this turn.'
    : '';

  return {
    primaryMove,
    candorLevel,
    preferReflectionOverQuestion,
    agencyReminder,
    promptGuidance: `${MOVE_GUIDANCE[primaryMove]}${rqNote}`,
  };
}
