/**
 * Avatar Feedback Core State Animations
 *
 * Visual state feedback for success, error, warning, and info.
 *
 * @module avatar-feedback/core-states
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { startFeedbackAnimation } from './persona-idle.js';
import { feedbackState, getAvatarFeedbackTokens, prefersReducedMotion } from './state.js';
import { whisperStatus } from './whisper.js';

/**
 * SUCCESS: Warm glow pulse + ring brightens
 */
export function feedbackSuccess(message?: string): void {
  if (!feedbackState.avatar || !feedbackState.avatarRing) return;

  if (prefersReducedMotion()) {
    if (message) whisperStatus(message, 'success');
    return;
  }

  startFeedbackAnimation();

  feedbackState.avatar.animate(
    [
      { filter: 'brightness(1) saturate(1)' },
      { filter: 'brightness(1.08) saturate(1.15)' },
      { filter: 'brightness(1.03) saturate(1.05)' },
      { filter: 'brightness(1) saturate(1)' },
    ],
    { duration: DURATION.DRAMATIC, easing: EASING.STANDARD }
  );

  feedbackState.avatarRing.animate(
    [
      { opacity: '0.6', transform: 'scale(1)' },
      { opacity: '0.9', transform: 'scale(1.03)' },
      { opacity: '0.7', transform: 'scale(1)' },
    ],
    { duration: DURATION.DELIBERATE, easing: EASING.STANDARD }
  );

  if (message) {
    whisperStatus(message, 'success', 2000);
  }
}

/**
 * ERROR: Quick shake + ring flickers
 */
export function feedbackError(message?: string): void {
  if (!feedbackState.avatarContainer || !feedbackState.avatarRing) return;

  if (prefersReducedMotion()) {
    if (message) whisperStatus(message, 'error');
    return;
  }

  startFeedbackAnimation();

  feedbackState.avatarContainer.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-3px)' },
      { transform: 'translateX(3px)' },
      { transform: 'translateX(-2px)' },
      { transform: 'translateX(2px)' },
      { transform: 'translateX(0)' },
    ],
    { duration: DURATION.SLOW, easing: EASING.STANDARD }
  );

  const errorColor = getAvatarFeedbackTokens().errorRingColor;
  feedbackState.avatarRing.animate(
    [
      { borderColor: 'var(--persona-primary)', opacity: '0.6' },
      { borderColor: errorColor, opacity: '0.8' },
      { borderColor: 'var(--persona-primary)', opacity: '0.5' },
      { borderColor: errorColor, opacity: '0.7' },
      { borderColor: 'var(--persona-primary)', opacity: '0.6' },
    ],
    { duration: DURATION.MODERATE, easing: EASING.EASE_OUT }
  );

  if (message) {
    whisperStatus(message, 'error', 3500);
  }
}

/**
 * WARNING: Curious tilt + ring pulses
 */
export function feedbackWarning(message?: string): void {
  if (!feedbackState.avatarContainer || !feedbackState.avatarRing) return;

  if (prefersReducedMotion()) {
    if (message) whisperStatus(message, 'warning');
    return;
  }

  startFeedbackAnimation();

  feedbackState.avatarContainer.animate(
    [
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(-4deg)' },
      { transform: 'rotate(2deg)' },
      { transform: 'rotate(0deg)' },
    ],
    { duration: DURATION.MODERATE, easing: EASING.SPRING }
  );

  feedbackState.avatarRing.animate(
    [
      { borderColor: 'var(--persona-primary)', opacity: '0.6' },
      { borderColor: 'var(--persona-secondary)', opacity: '0.9' },
      { borderColor: 'var(--persona-primary)', opacity: '0.6' },
    ],
    { duration: DURATION.DELIBERATE, easing: EASING.EASE_OUT }
  );

  if (message) {
    whisperStatus(message, 'warning', 3000);
  }
}

/**
 * INFO: Gentle nod + ring breathes
 */
export function feedbackInfo(message?: string): void {
  if (!feedbackState.avatarContainer) return;

  if (prefersReducedMotion()) {
    if (message) whisperStatus(message, 'info');
    return;
  }

  startFeedbackAnimation();

  feedbackState.avatarContainer.animate(
    [
      { transform: 'translateY(0)' },
      { transform: 'translateY(-2px)' },
      { transform: 'translateY(1px)' },
      { transform: 'translateY(0)' },
    ],
    { duration: DURATION.SLOW, easing: EASING.STANDARD }
  );

  if (message) {
    whisperStatus(message, 'info', 2500);
  }
}
