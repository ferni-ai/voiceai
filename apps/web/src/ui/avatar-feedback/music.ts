/**
 * Avatar Feedback Music Presence Animations
 *
 * Bass speaker reverberation, DJ fade-out, voice ducking, and restoration.
 *
 * @module avatar-feedback/music
 */

import { crisisAffectAllows } from '../face/crisis-face-hold.js';
import { feedbackStopConnecting, feedbackStopThinking } from './connection-states.js';
import { feedbackState, prefersReducedMotion } from './state.js';

/**
 * LISTENING TO MUSIC: Bass Speaker Reverberation
 */
export function feedbackMusicPresence(): void {
  if (!feedbackState.avatarContainer || !feedbackState.avatar || !crisisAffectAllows('squash')) {
    return;
  }

  if (prefersReducedMotion()) return;

  if (feedbackState.isDancing) return;
  feedbackState.isDancing = true;

  feedbackStopThinking();
  feedbackStopConnecting();

  feedbackState.avatarContainer.classList.add('is-listening-music');

  feedbackState.dancingAnimation = feedbackState.avatar.animate(
    [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.012)', filter: 'brightness(1.015)' },
      { transform: 'scale(0.997)', filter: 'brightness(0.995)' },
      { transform: 'scale(1.008)', filter: 'brightness(1.01)' },
      { transform: 'scale(1)', filter: 'brightness(1)' },
    ],
    {
      duration: 800,
      iterations: Infinity,
      easing: 'ease-in-out',
    }
  );
}

/**
 * Stop music animation - graceful transition back to rest
 */
export function feedbackStopDancing(): void {
  if (!feedbackState.isDancing) return;
  feedbackState.isDancing = false;

  if (feedbackState.dancingAnimation) {
    feedbackState.dancingAnimation.cancel();
    feedbackState.dancingAnimation = null;
  }

  if (feedbackState.dancingRingAnimation) {
    feedbackState.dancingRingAnimation.cancel();
    feedbackState.dancingRingAnimation = null;
  }

  if (feedbackState.avatar) {
    feedbackState.avatar.getAnimations().forEach((a) => a.cancel());
    feedbackState.avatar.animate([{ transform: 'scale(1)', filter: 'brightness(1) saturate(1)' }], {
      duration: 400,
      easing: 'ease-out',
      fill: 'forwards',
    });
  }

  if (feedbackState.avatarContainer) {
    feedbackState.avatarContainer.classList.remove('is-listening-music');
    feedbackState.avatarContainer.classList.remove('is-fading-music');
    feedbackState.avatarContainer.classList.remove('is-ducking-music');
  }
}

/**
 * DJ-style fade out - the bass speaker slows down as the track fades.
 */
export function feedbackFading(): void {
  if (!feedbackState.avatarContainer || !feedbackState.avatar) return;
  if (!feedbackState.isDancing) return;

  if (feedbackState.dancingAnimation) {
    feedbackState.dancingAnimation.cancel();
    feedbackState.dancingAnimation = null;
  }

  feedbackState.dancingAnimation = feedbackState.avatar.animate(
    [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.005)', filter: 'brightness(1.008)' },
      { transform: 'scale(1)', filter: 'brightness(0.99)' },
    ],
    {
      duration: 2000,
      iterations: 2,
      easing: 'ease-out',
    }
  );

  feedbackState.avatarContainer.classList.add('is-fading-music');
}

/**
 * DJ ducking - agent speaking over music.
 */
export function feedbackDucking(): void {
  if (!feedbackState.avatarContainer || !feedbackState.avatar) return;
  if (!feedbackState.isDancing) return;

  if (feedbackState.dancingAnimation) {
    feedbackState.dancingAnimation.cancel();
    feedbackState.dancingAnimation = null;
  }

  feedbackState.dancingAnimation = feedbackState.avatar.animate(
    [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.003)', filter: 'brightness(1.005)' },
      { transform: 'scale(1)', filter: 'brightness(1)' },
    ],
    {
      duration: 1200,
      iterations: Infinity,
      easing: 'ease-in-out',
    }
  );

  feedbackState.avatarContainer.classList.add('is-ducking-music');
}

/**
 * Restore full music presence after ducking ends.
 */
export function feedbackUnduck(): void {
  if (!feedbackState.avatarContainer || !feedbackState.avatar) return;
  if (!feedbackState.isDancing) return;

  feedbackState.avatarContainer.classList.remove('is-ducking-music');

  if (feedbackState.dancingAnimation) {
    feedbackState.dancingAnimation.cancel();
    feedbackState.dancingAnimation = null;
  }

  feedbackState.dancingAnimation = feedbackState.avatar.animate(
    [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.012)', filter: 'brightness(1.015)' },
      { transform: 'scale(0.997)', filter: 'brightness(0.995)' },
      { transform: 'scale(1.008)', filter: 'brightness(1.01)' },
      { transform: 'scale(1)', filter: 'brightness(1)' },
    ],
    {
      duration: 800,
      iterations: Infinity,
      easing: 'ease-in-out',
    }
  );
}

/**
 * Check if avatar is currently dancing
 */
export function isAvatarDancing(): boolean {
  return feedbackState.isDancing;
}
