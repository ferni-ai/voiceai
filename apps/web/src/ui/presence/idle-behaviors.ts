/**
 * Presence UI Idle Behaviors (Blink, Micro-Idle, Eye Tracking)
 *
 * Context-aware zen blinking, subtle weight-shift micro-idle movements,
 * and WALL-E curious mouse eye tracking.
 *
 * @module presence/idle-behaviors
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { avatarMotionAllowed } from '../avatar-motion/motion-allowed.js';
import { isNaturalBlinkEnabled } from '../avatar-motion/natural-blink.js';
import { presenceState, trackedTimeout } from './state.js';

// Eye tracking - WALL-E curious following
const EYE_TRACK_STRENGTH = 4;
const EYE_TRACK_SMOOTHING = 0.08;

// Blinking
const BLINK_DURATION = 150;
const MIN_BLINK_INTERVAL = 1500;

// Micro-idle movements
const MICRO_IDLE_INTERVAL_MIN = 3000;
const MICRO_IDLE_INTERVAL_MAX = 8000;

/**
 * Perform a zen blink animation.
 * The whole avatar squashes vertically - like closing eyes.
 */
export function performBlink(): void {
  if (!presenceState.avatarElement || !presenceState.avatarContainer) return;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // Don't blink while speaking (looks unnatural); natural blink owns blinks when on
  if (presenceState.isSpeaking || isNaturalBlinkEnabled()) return;

  // Prevent rapid blinking
  const now = Date.now();
  if (now - presenceState.lastBlinkTime < MIN_BLINK_INTERVAL) return;
  presenceState.lastBlinkTime = now;

  // Zen blink - whole avatar squashes flat then springs back
  presenceState.avatarElement.animate(
    [
      { transform: 'scaleY(1) scaleX(1)' },
      { transform: 'scaleY(0.15) scaleX(1.08)', offset: 0.4 }, // Quick close
      { transform: 'scaleY(1.02) scaleX(0.99)', offset: 0.85 }, // Slight overshoot
      { transform: 'scaleY(1) scaleX(1)' },
    ],
    {
      duration: BLINK_DURATION,
      easing: EASING.GENTLE,
    }
  );
}

// Deprecated - no longer using random interval blinking
export function startBlinking(): void {
  // Now context-aware - blinks triggered by state changes
}

export function stopBlinking(): void {
  if (presenceState.blinkTimeoutId) {
    clearTimeout(presenceState.blinkTimeoutId);
    presenceState.blinkTimeoutId = null;
  }
}

/**
 * Trigger an immediate blink (for manual testing or reactions).
 */
export function blink(): void {
  performBlink();
}

/**
 * Perform a subtle micro-movement.
 * Like someone shifting weight or slightly turning head.
 */
function performMicroIdleMovement(): void {
  if (!presenceState.avatarContainer) return;

  // Not while actively doing something, under reduced motion, or in a crisis hold
  if (
    presenceState.isSpeaking ||
    presenceState.isListening ||
    presenceState.microIdleAnimation ||
    !avatarMotionAllowed('idleMove')
  ) {
    return;
  }

  const movementType = Math.floor(Math.random() * 4);
  let keyframes: Keyframe[];

  switch (movementType) {
    case 0: // Slight head tilt
      keyframes = [
        { transform: 'rotate(0deg)' },
        { transform: `rotate(${(Math.random() - 0.5) * 3}deg)` },
        { transform: 'rotate(0deg)' },
      ];
      break;
    case 1: // Subtle weight shift
      keyframes = [
        { transform: 'translateX(0)' },
        { transform: `translateX(${(Math.random() - 0.5) * 2}px)` },
        { transform: 'translateX(0)' },
      ];
      break;
    case 2: // Tiny settle
      keyframes = [
        { transform: 'translateY(0)' },
        { transform: 'translateY(0.5px)' },
        { transform: 'translateY(-0.3px)' },
        { transform: 'translateY(0)' },
      ];
      break;
    case 3: // Curious head turn
    default: {
      const direction = Math.random() > 0.5 ? 1 : -1;
      keyframes = [
        { transform: 'rotate(0deg) translateX(0)' },
        { transform: `rotate(${direction * 1.5}deg) translateX(${direction * 1}px)` },
        { transform: 'rotate(0deg) translateX(0)' },
      ];
      break;
    }
  }

  presenceState.microIdleAnimation = presenceState.avatarContainer.animate(keyframes, {
    duration: DURATION.CELEBRATION + Math.random() * DURATION.SLOW,
    easing: EASING.GENTLE,
    composite: 'add',
  });

  presenceState.microIdleAnimation.onfinish = () => {
    presenceState.microIdleAnimation = null;
  };
}

/**
 * Start subtle micro-movements when idle.
 */
export function startMicroIdleMovements(): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const scheduleMicroMovement = () => {
    const delay =
      MICRO_IDLE_INTERVAL_MIN + Math.random() * (MICRO_IDLE_INTERVAL_MAX - MICRO_IDLE_INTERVAL_MIN);

    presenceState.microIdleTimeoutId = trackedTimeout(() => {
      performMicroIdleMovement();
      scheduleMicroMovement();
    }, delay);
  };

  scheduleMicroMovement();
}

export function stopMicroIdleMovements(): void {
  if (presenceState.microIdleTimeoutId) {
    clearTimeout(presenceState.microIdleTimeoutId);
    presenceState.microIdleTimeoutId = null;
  }
  if (presenceState.microIdleAnimation) {
    presenceState.microIdleAnimation.cancel();
    presenceState.microIdleAnimation = null;
  }
}

export function handleMouseMove(e: MouseEvent): void {
  presenceState.lastMouseX = e.clientX;
  presenceState.lastMouseY = e.clientY;
  startEyeTracking(); // the loop stops itself once the gaze settles
}

/**
 * WALL-E style eye tracking: smooth, slightly lagging, eases back to centre.
 * Runs only until the gaze settles; mousemove restarts it.
 */
export function startEyeTracking(): void {
  if (presenceState.eyeTrackingFrame !== null || !presenceState.avatarElement) return;
  let lastTime = performance.now();
  const trackEyes = (currentTime: number) => {
    const deltaTime = Math.min(currentTime - lastTime, 50);
    lastTime = currentTime;

    if (presenceState.avatarElement && presenceState.avatarContainer) {
      const rect = presenceState.avatarElement.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const dx = presenceState.lastMouseX - centerX;
      const dy = presenceState.lastMouseY - centerY;
      const distance = Math.sqrt(dx * dx + dy * dy);

      let targetOffsetX = 0;
      let targetOffsetY = 0;

      if (distance > 10) {
        const maxDistance = 500;
        const normalizedDistance = Math.min(distance / maxDistance, 1);
        const interestFactor = 1 - normalizedDistance * normalizedDistance * 0.5;

        targetOffsetX = (dx / distance) * EYE_TRACK_STRENGTH * interestFactor;
        targetOffsetY = (dy / distance) * EYE_TRACK_STRENGTH * interestFactor * 0.6;
      }

      const movingToward = Math.abs(targetOffsetX) > Math.abs(presenceState.currentOffsetX);
      const smoothing = movingToward ? EYE_TRACK_SMOOTHING * 1.5 : EYE_TRACK_SMOOTHING * 0.8;
      const timeAdjusted = smoothing * (deltaTime / 16.67);

      presenceState.currentOffsetX +=
        (targetOffsetX - presenceState.currentOffsetX) * Math.min(timeAdjusted, 0.3);
      presenceState.currentOffsetY +=
        (targetOffsetY - presenceState.currentOffsetY) * Math.min(timeAdjusted, 0.3);

      presenceState.avatarContainer.style.setProperty(
        '--eye-offset-x',
        `${presenceState.currentOffsetX.toFixed(2)}px`
      );
      presenceState.avatarContainer.style.setProperty(
        '--eye-offset-y',
        `${presenceState.currentOffsetY.toFixed(2)}px`
      );
      if (
        Math.abs(targetOffsetX - presenceState.currentOffsetX) +
          Math.abs(targetOffsetY - presenceState.currentOffsetY) <
        0.02
      ) {
        presenceState.eyeTrackingFrame = null;
        return;
      }
    }
    presenceState.eyeTrackingFrame = requestAnimationFrame(trackEyes);
  };

  presenceState.eyeTrackingFrame = requestAnimationFrame(trackEyes);
}

export function stopEyeTracking(): void {
  if (presenceState.eyeTrackingFrame !== null) {
    cancelAnimationFrame(presenceState.eyeTrackingFrame);
    presenceState.eyeTrackingFrame = null;
  }
}
