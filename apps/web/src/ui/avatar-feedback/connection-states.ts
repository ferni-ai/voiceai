/**
 * Avatar Feedback Connection, Listening & Thinking Animations
 *
 * Visual state feedback for connecting, disconnected, listening, and thinking.
 *
 * @module avatar-feedback/connection-states
 */

import {
  DURATION,
  EASING,
  registerAnimation,
  unregisterAnimation,
} from '../../config/animation-constants.js';
import {
  ANIMATION_TARGET_FEEDBACK,
  ANIMATION_TARGET_IDLE,
  feedbackState,
  getAvatarFeedbackTokens,
} from './state.js';

/**
 * Stop connecting animation
 */
export function feedbackStopConnecting(): void {
  if (feedbackState.connectingAnimation) {
    feedbackState.connectingAnimation.cancel();
    feedbackState.connectingAnimation = null;
  }

  if (feedbackState.avatarRing) {
    feedbackState.avatarRing.getAnimations().forEach((a) => {
      if (a !== feedbackState.connectingAnimation) return;
      a.cancel();
    });
  }
}

/**
 * CONNECTING: Ring spins slowly
 */
export function feedbackConnecting(): void {
  if (!feedbackState.avatarRing) return;

  feedbackStopConnecting();

  feedbackState.connectingAnimation = feedbackState.avatarRing.animate(
    [
      { transform: 'rotate(0deg)', opacity: '0.5' },
      { transform: 'rotate(180deg)', opacity: '0.7' },
      { transform: 'rotate(360deg)', opacity: '0.5' },
    ],
    { duration: DURATION.GLACIAL, iterations: Infinity, easing: EASING.LINEAR }
  );
}

/**
 * DISCONNECTED: Avatar dims, exhales
 */
export function feedbackDisconnected(): void {
  if (!feedbackState.avatar || !feedbackState.avatarRing) return;

  feedbackStopConnecting();

  feedbackState.avatar.animate(
    [
      { filter: 'brightness(1)', opacity: '1' },
      { filter: 'brightness(0.95)', opacity: '0.9' },
      { filter: 'brightness(1)', opacity: '1' },
    ],
    { duration: DURATION.MODERATE, easing: EASING.EASE_OUT }
  );

  feedbackState.avatarRing.animate([{ opacity: '0.6' }, { opacity: '0.3' }, { opacity: '0.5' }], {
    duration: DURATION.MODERATE,
    easing: EASING.EASE_OUT,
  });
}

/**
 * LISTENING: Subtle attention pulse
 */
export function feedbackListening(): void {
  if (!feedbackState.avatarRing) return;

  const tokens = getAvatarFeedbackTokens();
  feedbackState.avatarRing.animate(
    [
      { opacity: '0.5', boxShadow: tokens.shadowRingOff },
      { opacity: '0.7', boxShadow: tokens.shadowRingPeak },
      { opacity: '0.6', boxShadow: tokens.shadowRingRest },
    ],
    { duration: DURATION.CELEBRATION, easing: EASING.EASE_OUT }
  );
}

/**
 * THINKING: Cool tint + ring pulses
 */
export function feedbackThinking(): void {
  if (!feedbackState.avatar || !feedbackState.avatarRing) return;

  if (feedbackState.personaIdleAnimation) {
    feedbackState.personaIdleAnimation.cancel();
    feedbackState.personaIdleAnimation = null;
    unregisterAnimation(ANIMATION_TARGET_IDLE);
  }
  registerAnimation(ANIMATION_TARGET_FEEDBACK);

  feedbackState.avatar.animate(
    [
      { filter: 'brightness(1) saturate(1) hue-rotate(0deg)' },
      { filter: 'brightness(0.98) saturate(0.95) hue-rotate(5deg)' },
    ],
    { duration: DURATION.SLOW, easing: EASING.EASE_OUT, fill: 'forwards' }
  );

  feedbackState.avatarRing.animate(
    [
      { opacity: '0.5', transform: 'scale(1)' },
      { opacity: '0.7', transform: 'scale(1.02)' },
      { opacity: '0.5', transform: 'scale(1)' },
    ],
    { duration: DURATION.GLACIAL, iterations: Infinity, easing: EASING.EASE_IN_OUT }
  );
}

/**
 * Stop thinking animation
 */
export function feedbackStopThinking(): void {
  if (!feedbackState.avatar || !feedbackState.avatarRing) return;

  unregisterAnimation(ANIMATION_TARGET_FEEDBACK);

  feedbackState.avatar.animate([{ filter: 'brightness(1) saturate(1) hue-rotate(0deg)' }], {
    duration: DURATION.NORMAL,
    easing: EASING.EASE_OUT,
    fill: 'forwards',
  });

  feedbackState.avatarRing.getAnimations().forEach((a) => a.cancel());
}
