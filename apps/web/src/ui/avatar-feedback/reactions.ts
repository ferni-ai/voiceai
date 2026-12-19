/**
 * Avatar Feedback Micro-Reactions & Pixar CSS Reactions
 *
 * Triggers CSS keyframe reaction classes on the avatar container.
 *
 * @module avatar-feedback/reactions
 */

import { crisisAffectAllows } from '../face/crisis-face-hold.js';
import { feedbackLog, feedbackState, trackedTimeout } from './state.js';
import type { PixarReactionType, ReactionType } from './types.js';

const PLAYFUL_REACTIONS = new Set<ReactionType>(['happy', 'laugh', 'surprise']); // held in a crisis

/**
 * Play a Pixar-quality reaction using CSS keyframe animations.
 */
export function playPixarReaction(type: PixarReactionType): void {
  if (!feedbackState.avatarContainer || (type === 'bounce' && !crisisAffectAllows('squash'))) {
    return;
  }

  const durations: Record<PixarReactionType, number> = {
    nod: 400,
    shake: 400,
    bounce: 500,
    pulse: 600,
  };

  feedbackState.avatarContainer.classList.remove(
    'react-nod',
    'react-shake',
    'react-bounce',
    'react-pulse'
  );

  // Force reflow to restart animation
  void feedbackState.avatarContainer.offsetWidth;

  feedbackState.avatarContainer.classList.add(`react-${type}`);

  feedbackLog.debug(`🎬 Pixar reaction: ${type}`);

  trackedTimeout(() => {
    feedbackState.avatarContainer?.classList.remove(`react-${type}`);
  }, durations[type] + 50);
}

/**
 * Trigger a fun micro-reaction on the avatar.
 */
export function triggerReaction(reaction: ReactionType): void {
  const coach = document.getElementById('coach');
  if (!coach || (PLAYFUL_REACTIONS.has(reaction) && !crisisAffectAllows('squash'))) return;

  coach.classList.remove(
    'reaction-happy',
    'reaction-curious',
    'reaction-empathy',
    'reaction-laugh',
    'reaction-surprise'
  );

  // Force reflow to restart animation
  void coach.offsetWidth;

  coach.classList.add(`reaction-${reaction}`);

  feedbackLog.debug(`🎭 Avatar reaction: ${reaction}`);

  trackedTimeout(() => {
    coach.classList.remove(`reaction-${reaction}`);
  }, 850);
}

/**
 * Trigger a random fun reaction (for testing or random delight moments)
 */
export function triggerRandomReaction(): void {
  const reactions: ReactionType[] = ['happy', 'curious', 'empathy', 'laugh', 'surprise'];
  const randomReaction = reactions[Math.floor(Math.random() * reactions.length)];
  if (randomReaction) {
    triggerReaction(randomReaction);
  }
}
