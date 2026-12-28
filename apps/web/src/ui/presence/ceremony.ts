/**
 * Presence UI Farewell & Settling Ceremony
 *
 * Warm goodbye gesture, peaceful settling close after goodbye ceremony,
 * and reset when reconnecting.
 *
 * @module presence/ceremony
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { presenceState, trackedTimeout } from './state.js';

/**
 * Farewell animation - warm, gentle goodbye motion.
 */
export function farewell(): void {
  if (!presenceState.avatarContainer || !presenceState.avatarElement) return;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    presenceState.avatarElement.animate(
      [
        { filter: 'brightness(1)', offset: 0 },
        { filter: 'brightness(1.1)', offset: 0.5 },
        { filter: 'brightness(1)', offset: 1 },
      ],
      {
        duration: DURATION.CELEBRATION,
        easing: EASING.GENTLE,
      }
    );
    return;
  }

  const farewellKeyframes: Keyframe[] = [
    { transform: 'translateY(0) scale(1) rotate(0deg)', offset: 0 },
    { transform: 'translateY(-2px) scale(1.02) rotate(0deg)', offset: 0.1 },
    { transform: 'translateY(4px) scale(0.98) rotate(2deg)', offset: 0.3 },
    { transform: 'translateY(3px) scale(0.985) rotate(1.5deg)', offset: 0.45 },
    { transform: 'translateY(0) scale(1) rotate(0.5deg)', offset: 0.7 },
    { transform: 'translateY(-1px) scale(1.01) rotate(0deg)', offset: 0.85 },
    { transform: 'translateY(0) scale(1) rotate(0deg)', offset: 1 },
  ];

  presenceState.avatarContainer.animate(farewellKeyframes, {
    duration: DURATION.CELEBRATION + DURATION.SLOW, // ~1100ms - deliberate and warm
    easing: EASING.GENTLE,
    fill: 'forwards',
    composite: 'add',
  });

  presenceState.avatarElement.animate(
    [
      { filter: 'brightness(1) saturate(1)', offset: 0 },
      { filter: 'brightness(1.12) saturate(1.15)', offset: 0.3 },
      { filter: 'brightness(1.15) saturate(1.2)', offset: 0.5 },
      { filter: 'brightness(1.1) saturate(1.1)', offset: 0.75 },
      { filter: 'brightness(1.05) saturate(1.05)', offset: 1 },
    ],
    {
      duration: DURATION.CELEBRATION + DURATION.SLOW,
      easing: EASING.GENTLE,
      fill: 'forwards',
    }
  );
}

/**
 * 🌙 Settling animation - peaceful close after goodbye ceremony.
 * @returns Promise that resolves when the settling animation completes
 */
export function settling(): Promise<void> {
  return new Promise((resolve) => {
    if (!presenceState.avatarContainer || !presenceState.avatarElement) {
      resolve();
      return;
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      presenceState.avatarElement.animate(
        [
          { filter: 'brightness(1)', opacity: '1', offset: 0 },
          { filter: 'brightness(0.95)', opacity: '0.9', offset: 1 },
        ],
        {
          duration: DURATION.DRAMATIC,
          easing: EASING.GENTLE,
          fill: 'forwards',
        }
      );
      trackedTimeout(resolve, DURATION.DRAMATIC);
      return;
    }

    if (presenceState.breathingAnimation) {
      presenceState.breathingAnimation.playbackRate = 0.3;
      trackedTimeout(() => {
        if (presenceState.breathingAnimation) {
          presenceState.breathingAnimation.pause();
        }
      }, DURATION.SLOW);
    }

    if (presenceState.glowAnimation) {
      presenceState.glowAnimation.playbackRate = 0.3;
      trackedTimeout(() => {
        if (presenceState.glowAnimation) {
          presenceState.glowAnimation.pause();
        }
      }, DURATION.SLOW);
    }

    const settlingKeyframes: Keyframe[] = [
      { transform: 'translateY(0) scale(1)', opacity: '1', offset: 0 },
      { transform: 'translateY(2px) scale(0.98)', opacity: '0.95', offset: 0.4 },
      { transform: 'translateY(3px) scale(0.96)', opacity: '0.85', offset: 1 },
    ];

    const settlingAnimation = presenceState.avatarContainer.animate(settlingKeyframes, {
      duration: DURATION.GLACIAL, // 1500ms - slow, peaceful
      easing: EASING.GENTLE,
      fill: 'forwards',
    });

    presenceState.avatarElement.animate(
      [
        { filter: 'brightness(1.05) saturate(1.05)', offset: 0 },
        { filter: 'brightness(1.02) saturate(1.02)', offset: 0.5 },
        { filter: 'brightness(0.95) saturate(0.9)', offset: 1 },
      ],
      {
        duration: DURATION.GLACIAL,
        easing: EASING.GENTLE,
        fill: 'forwards',
      }
    );

    settlingAnimation.onfinish = () => {
      resolve();
    };
  });
}

/**
 * Reset from settling state - used when reconnecting after goodbye.
 */
export function resetFromSettling(): void {
  if (!presenceState.avatarContainer || !presenceState.avatarElement) return;

  presenceState.avatarContainer.animate(
    [
      { transform: 'translateY(3px) scale(0.96)', opacity: '0.85', offset: 0 },
      { transform: 'translateY(0) scale(1)', opacity: '1', offset: 1 },
    ],
    {
      duration: DURATION.NORMAL,
      easing: EASING.SPRING,
      fill: 'forwards',
    }
  );

  presenceState.avatarElement.animate(
    [
      { filter: 'brightness(0.95) saturate(0.9)', offset: 0 },
      { filter: 'brightness(1) saturate(1)', offset: 1 },
    ],
    {
      duration: DURATION.NORMAL,
      easing: EASING.SPRING,
      fill: 'forwards',
    }
  );

  if (presenceState.breathingAnimation) {
    presenceState.breathingAnimation.playbackRate = 1;
    presenceState.breathingAnimation.play();
  }
  if (presenceState.glowAnimation) {
    presenceState.glowAnimation.playbackRate = 1;
    presenceState.glowAnimation.play();
  }
}
