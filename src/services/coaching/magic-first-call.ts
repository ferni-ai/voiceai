/**
 * Magic First-3-Minutes Onboarding Director (MAGIC_FIRST_CALL).
 *
 * Replaces form-like onboarding with four natural conversational beats so a
 * brand-new caller experiences warmth, deep perception, one immediate real-world
 * win, and an earned reason to come back tomorrow.
 *
 * Hard rule: yields immediately if the caller brings crisis or acute distress.
 * Presence always beats choreography. All hints obey voice text rules.
 *
 * @module services/coaching/magic-first-call
 */

type FirstCallBeat =
  'warm_spark' | 'perceptive_mirror' | 'instant_win' | 'earned_callback' | 'yielded';

export interface FirstCallState {
  readonly isFirstCall: boolean;
  readonly turnNumber: number;
  readonly callerNameKnown: boolean;
  readonly topOfMindCaptured: boolean;
  readonly instantWinDelivered: boolean;
  readonly callbackScheduled: boolean;
  readonly acuteDistress?: boolean;
  readonly crisisRisk?: boolean;
}

interface FirstCallDirection {
  readonly beat: FirstCallBeat;
  readonly instruction: string;
}

/**
 * Determine which beat the first call should inhabit on this turn.
 */
function selectFirstCallBeat(state: FirstCallState): FirstCallBeat {
  if (!state.isFirstCall || state.crisisRisk || state.acuteDistress) return 'yielded';
  if (state.callbackScheduled || state.turnNumber > 10) return 'yielded';
  if (!state.topOfMindCaptured || state.turnNumber <= 1) return 'warm_spark';
  if (state.turnNumber <= 3 && !state.instantWinDelivered) return 'perceptive_mirror';
  if (!state.instantWinDelivered) return 'instant_win';
  return 'earned_callback';
}

const BEAT_INSTRUCTIONS: Record<Exclude<FirstCallBeat, 'yielded'>, string> = {
  warm_spark:
    'First-call beat 1 (warm spark): Keep it effortless and human. Skip questionnaires. Match their energy, greet them with genuine warmth, and ask one easy question about what is really on their mind today.',
  perceptive_mirror:
    'First-call beat 2 (perceptive mirror): Reflect back the subtle feeling or tension underneath what they just shared so they feel unmistakably heard, without sounding clinical.',
  instant_win:
    'First-call beat 3 (instant win): Offer to take one real thing off their plate right now, such as setting a timely reminder, capturing a task, or rehearsing a tough conversation in two minutes.',
  earned_callback:
    'First-call beat 4 (earned callback): Close warmly around the one thing that mattered most today and offer a simple, low-pressure check-in tomorrow so picking back up feels natural.',
};

/**
 * Render prompt direction for the current first-call beat, or null when yielded.
 */
export function buildFirstCallDirection(state: FirstCallState): FirstCallDirection | null {
  const beat = selectFirstCallBeat(state);
  if (beat === 'yielded') return null;
  return {
    beat,
    instruction: BEAT_INSTRUCTIONS[beat],
  };
}
