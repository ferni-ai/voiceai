/**
 * Avatar Feedback Persona Idle Behaviors & Coordination
 *
 * Manages persona-specific idle animations, entrance coordination, and
 * animation conflict registration.
 *
 * @module avatar-feedback/persona-idle
 */

import {
  getEasing,
  getPersonaAnimationProfile,
  type PersonaAnimationProfile,
} from '@design-system/tokens';
import {
  DURATION,
  isAnimating,
  registerAnimation,
  unregisterAnimation,
} from '../../config/animation-constants.js';
import {
  ANIMATION_TARGET_FEEDBACK,
  ANIMATION_TARGET_IDLE,
  feedbackState,
  trackedTimeout,
} from './state.js';

function performPersonaIdleAnimation(profile: PersonaAnimationProfile): void {
  if (!feedbackState.avatarContainer || feedbackState.personaIdleAnimation) return;
  if (feedbackState.isDancing) return;
  if (isAnimating(ANIMATION_TARGET_FEEDBACK)) return;
  if (!registerAnimation(ANIMATION_TARGET_IDLE)) return;

  let keyframes: Keyframe[];
  let duration: number;

  switch (profile.thinkingStyle) {
    case 'curious-tilt':
      keyframes = [
        { transform: 'rotate(0deg) translateX(0)' },
        {
          transform: `rotate(${(Math.random() - 0.5) * 5}deg) translateX(${(Math.random() - 0.5) * 3}px)`,
        },
        { transform: 'rotate(0deg) translateX(0)' },
      ];
      duration = DURATION.CELEBRATION * profile.timingMultiplier;
      break;

    case 'contemplative-pause':
      keyframes = [
        { transform: 'translateY(0) scale(1, 1)' },
        { transform: 'translateY(-1px) scale(0.998, 1.002)' },
        { transform: 'translateY(0.5px) scale(1.001, 0.999)' },
        { transform: 'translateY(0) scale(1, 1)' },
      ];
      duration = DURATION.DRAMATIC * profile.timingMultiplier;
      break;

    case 'rapid-process':
      keyframes = [
        { transform: 'rotate(0deg)' },
        { transform: 'rotate(2deg) translateY(-1px)' },
        { transform: 'rotate(-1deg) translateY(0.5px)' },
        { transform: 'rotate(0deg)' },
      ];
      duration = DURATION.SLOW * profile.timingMultiplier;
      break;

    case 'careful-consideration':
      keyframes = [
        { transform: 'translateX(0) rotate(0deg)' },
        { transform: 'translateX(1px) rotate(0.5deg)' },
        { transform: 'translateX(-0.5px) rotate(-0.3deg)' },
        { transform: 'translateX(0) rotate(0deg)' },
      ];
      duration = DURATION.CELEBRATION * profile.timingMultiplier;
      break;

    case 'methodical':
      keyframes = [
        { transform: 'translateY(0)' },
        { transform: 'translateY(-0.8px)' },
        { transform: 'translateY(0.3px)' },
        { transform: 'translateY(0)' },
      ];
      duration = DURATION.DELIBERATE * profile.timingMultiplier;
      break;

    case 'brainstorm-burst':
      keyframes = [
        { transform: 'scale(1, 1) rotate(0deg)' },
        {
          transform: `scale(${1 + profile.bounciness * 0.02}, ${1 - profile.bounciness * 0.01}) rotate(${(Math.random() - 0.5) * 3}deg)`,
        },
        { transform: 'scale(0.998, 1.002) rotate(0deg)' },
        { transform: 'scale(1, 1) rotate(0deg)' },
      ];
      duration = DURATION.SLOW * profile.timingMultiplier;
      break;

    default:
      keyframes = [
        { transform: 'translateY(0)' },
        { transform: 'translateY(-1px)' },
        { transform: 'translateY(0)' },
      ];
      duration = DURATION.DELIBERATE;
  }

  const easing = getEasing(profile.easingPreference);

  feedbackState.personaIdleAnimation = feedbackState.avatarContainer.animate(keyframes, {
    duration,
    easing,
    composite: 'add',
  });

  feedbackState.personaIdleAnimation.onfinish = () => {
    feedbackState.personaIdleAnimation = null;
    unregisterAnimation(ANIMATION_TARGET_IDLE);
  };
}

export function startPersonaIdleBehaviors(): void {
  if (!feedbackState.avatarContainer) return;

  if (!feedbackState.entranceComplete) {
    feedbackState.pendingIdleStart = true;
    return;
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const profile = getPersonaAnimationProfile(feedbackState.currentPersonaId);
  if (!profile) return;

  const scheduleIdleAnimation = () => {
    const baseInterval = 5000;
    const interval = baseInterval * profile.timingMultiplier;
    const variance = interval * 0.4;
    const delay = interval + (Math.random() * variance - variance / 2);

    feedbackState.personaIdleTimeoutId = setTimeout(() => {
      performPersonaIdleAnimation(profile);
      scheduleIdleAnimation();
    }, delay);
  };

  scheduleIdleAnimation();
}

export function stopPersonaIdleBehaviors(): void {
  if (feedbackState.personaIdleTimeoutId) {
    clearTimeout(feedbackState.personaIdleTimeoutId);
    feedbackState.personaIdleTimeoutId = null;
  }
  if (feedbackState.personaIdleAnimation) {
    feedbackState.personaIdleAnimation.cancel();
    feedbackState.personaIdleAnimation = null;
  }
  unregisterAnimation(ANIMATION_TARGET_IDLE);
}

/**
 * Set the current persona for persona-specific animations.
 */
export function setPersona(personaId: string): void {
  feedbackState.currentPersonaId = personaId;
  stopPersonaIdleBehaviors();
  if (feedbackState.entranceComplete) {
    startPersonaIdleBehaviors();
  }
}

/**
 * Signal that entrance animations are complete to unlock idle behaviors.
 */
export function setEntranceComplete(): void {
  feedbackState.entranceComplete = true;

  if (feedbackState.pendingIdleStart) {
    feedbackState.pendingIdleStart = false;
    trackedTimeout(() => {
      startPersonaIdleBehaviors();
    }, 200);
  }
}

/**
 * Stop idle animation and register a short-lived feedback animation.
 */
export function startFeedbackAnimation(): boolean {
  if (feedbackState.personaIdleAnimation) {
    feedbackState.personaIdleAnimation.cancel();
    feedbackState.personaIdleAnimation = null;
    unregisterAnimation(ANIMATION_TARGET_IDLE);
  }

  registerAnimation(ANIMATION_TARGET_FEEDBACK);

  trackedTimeout(() => {
    unregisterAnimation(ANIMATION_TARGET_FEEDBACK);
  }, DURATION.DRAMATIC);

  return true;
}
