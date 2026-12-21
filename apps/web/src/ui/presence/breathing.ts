/**
 * Presence UI Breathing, Glow, Lean-In & Breath Sync
 *
 * Character-quality squash-and-stretch breathing, secondary glow pulse,
 * attentive listening lean-in, crisis-hold settle, and Ferni EQ breath sync.
 *
 * @module presence/breathing
 */

import { DURATION, EASING, safeAnimate } from '../../config/animation-constants.js';
import { breathingComposite } from '../avatar-motion/compositor.js';
import { startAvatarGlowPulse } from '../avatar-motion/glow-layer.js';
import { avatarMotionAllowed } from '../avatar-motion/motion-allowed.js';
import { isCrisisFaceHeld } from '../face/crisis-face-hold.js';
import { settleAudioSpringForHold } from './audio-spring-physics.js';
import { getBreathingDuration, getCharacterParams, presenceLog, presenceState } from './state.js';

/**
 * Secondary Action: Glow pulse slightly out of phase with breathing.
 * This creates the "alive" feeling - like a heartbeat underneath.
 */
function startGlowAnimation(breathDuration: number): void {
  if (!presenceState.avatarElement) return;

  if (presenceState.glowAnimation) {
    presenceState.glowAnimation.cancel();
  }

  // Glow is slightly faster, creating a subtle "heartbeat" effect
  const glowDuration = breathDuration * 0.85;

  // Opacity of a soft-light layer, not a filter on the avatar (see glow-layer.ts)
  presenceState.glowAnimation = startAvatarGlowPulse(presenceState.avatarElement, glowDuration);
}

/**
 * Start the character-quality breathing animation.
 */
export function startBreathingAnimation(): void {
  if (!presenceState.avatarContainer) return;

  if (presenceState.breathingAnimation) {
    presenceState.breathingAnimation.cancel();
  }

  const p = getCharacterParams();
  const duration = getBreathingDuration();

  const keyframes: Keyframe[] = [
    {
      transform: 'scale3d(1, 1, 1) translate3d(0, 0, 0) rotate(0deg)',
      offset: 0,
    },
    {
      transform: `scale3d(1.003, 0.997, 1) translate3d(0, 0.5px, 0) rotate(${-p.rotate * 0.3}deg)`,
      offset: 0.08,
    },
    {
      transform: `scale3d(${p.scaleX}, ${p.scaleY}, 1) translate3d(0, ${p.translateY}px, 0) rotate(${p.rotate}deg)`,
      offset: 0.35,
    },
    {
      transform: `scale3d(${p.scaleX * 0.998}, ${p.scaleY * 1.003}, 1) translate3d(0, ${p.translateY * 1.1}px, 0) rotate(${p.rotate * 1.1}deg)`,
      offset: 0.42,
    },
    {
      transform: `scale3d(${p.scaleX * 1.001}, ${p.scaleY * 0.997}, 1) translate3d(0, ${p.translateY * 0.7}px, 0) rotate(${p.rotate * 0.6}deg)`,
      offset: 0.55,
    },
    {
      transform: `scale3d(1.001, 1.001, 1) translate3d(0, ${p.translateY * 0.3}px, 0) rotate(${p.rotate * 0.2}deg)`,
      offset: 0.75,
    },
    {
      transform: 'scale3d(0.999, 1.001, 1) translate3d(0, 0.3px, 0) rotate(-0.1deg)',
      offset: 0.92,
    },
    {
      transform: 'scale3d(1, 1, 1) translate3d(0, 0, 0) rotate(0deg)',
      offset: 1,
    },
  ];

  presenceState.breathingAnimation = safeAnimate(presenceState.avatarContainer, keyframes, {
    duration,
    iterations: Infinity,
    easing: EASING.STANDARD, // Smooth ease-in-out
    fill: 'both',
    composite: breathingComposite(), // 'add' under ferni:avatar-compositor
  });

  startGlowAnimation(duration);
}

/**
 * Start the attentive lean-in animation when user begins speaking.
 */
export function startAttentiveLeanIn(): void {
  if (!presenceState.avatarContainer) return;

  if (presenceState.leanInAnimation) {
    presenceState.leanInAnimation.cancel();
  }

  if (!avatarMotionAllowed('listenLean')) return; // reduced motion or the crisis hold

  const leanInKeyframes: Keyframe[] = [
    {
      transform: 'translateY(0) scale(1, 1) rotate(0deg)',
      offset: 0,
    },
    {
      transform: 'translateY(1px) scale(1.002, 0.998) rotate(-0.3deg)',
      offset: 0.08,
    },
    {
      transform: 'translateY(-4px) scale(0.997, 1.003) rotate(0.5deg)',
      offset: 0.25,
    },
    {
      transform: 'translateY(-5.5px) scale(0.996, 1.004) rotate(0.8deg)',
      offset: 0.35,
    },
    {
      transform: 'translateY(-4.5px) scale(0.998, 1.002) rotate(0.5deg)',
      offset: 0.5,
    },
    {
      transform: 'translateY(-4.2px) scale(0.998, 1.002) rotate(0.3deg)',
      offset: 0.65,
    },
    {
      transform: 'translateY(-4.8px) scale(0.998, 1.002) rotate(0.7deg)',
      offset: 0.8,
    },
    {
      transform: 'translateY(-4.5px) scale(0.998, 1.002) rotate(0.5deg)',
      offset: 1,
    },
  ];

  presenceState.leanInAnimation = presenceState.avatarContainer.animate(leanInKeyframes, {
    duration: DURATION.AMBIENT_FAST * 0.8, // Slow, gentle movement
    iterations: Infinity,
    easing: EASING.STANDARD,
    fill: 'forwards',
    composite: 'add', // Add to existing breathing animation
  });
}

/**
 * Stop the attentive lean-in with a smooth return to neutral.
 */
export function stopAttentiveLeanIn(): void {
  if (!presenceState.avatarContainer || !presenceState.leanInAnimation) return;
  const currentTransform = getComputedStyle(presenceState.avatarContainer).transform || 'none';
  presenceState.leanInAnimation.cancel();
  presenceState.leanInAnimation = null;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const settleBackKeyframes: Keyframe[] = [
    { transform: currentTransform, offset: 0 },
    ...(isCrisisFaceHeld()
      ? []
      : [{ transform: 'translateY(1px) scale(1.001, 0.999) rotate(-0.2deg)', offset: 0.5 }]),
    { transform: 'translateY(0) scale(1, 1) rotate(0deg)', offset: 1 },
  ];

  presenceState.avatarContainer.animate(settleBackKeyframes, {
    duration: DURATION.DELIBERATE,
    easing: isCrisisFaceHeld() ? EASING.GENTLE : EASING.STANDARD,
    fill: 'forwards',
    composite: 'add',
  });
}

/** A crisis hold started: the listening lean eases back, and an idle move heading out turns back. */
export function settleForHold(): void {
  stopAttentiveLeanIn();
  settleAudioSpringForHold();
  const idle = presenceState.microIdleAnimation;
  if (idle && (idle.effect?.getComputedTiming().progress ?? 1) < 0.5) idle.reverse();
}

/**
 * Update breathing animation when state changes.
 * Preserves phase for seamless transition.
 */
export function updateBreathingAnimation(): void {
  if (!presenceState.avatarContainer) {
    startBreathingAnimation();
    return;
  }

  const currentPhase = presenceState.breathingAnimation?.currentTime;
  const oldDuration = getBreathingDuration();

  startBreathingAnimation();

  if (presenceState.breathingAnimation && currentPhase !== undefined) {
    const newDuration = getBreathingDuration();
    const phaseTime = Number(currentPhase);
    const phaseRatio = (phaseTime % oldDuration) / oldDuration;
    presenceState.breathingAnimation.currentTime = phaseRatio * newDuration;
  }
}

function getEffectiveBreathDuration(): number {
  if (presenceState.customBreathDuration > 0) {
    return presenceState.customBreathDuration;
  }
  return getBreathingDuration();
}

function restartBreathingWithCustomDuration(): void {
  if (!presenceState.avatarContainer || !presenceState.breathingAnimation) return;

  const currentTime = presenceState.breathingAnimation.currentTime;
  const currentDuration = presenceState.breathingAnimation.effect?.getComputedTiming().duration;

  if (currentDuration && typeof currentTime === 'number') {
    const phase = (currentTime % (currentDuration as number)) / (currentDuration as number);
    presenceState.breathingAnimation.cancel();

    const newDuration = getEffectiveBreathDuration();
    startBreathingAnimation();

    if (presenceState.breathingAnimation) {
      presenceState.breathingAnimation.currentTime = phase * newDuration;
    }
  }
}

/**
 * Handle breath sync events from Ferni EQ system
 * Adjusts avatar breathing to mirror user's breath rate (calming effect)
 */
export function handleBreathSync(event: CustomEvent<{ rate: number; depth?: string }>): void {
  const { rate, depth } = event.detail;
  const targetDuration = Math.round(60000 / rate);
  presenceState.customBreathDuration = Math.max(2000, Math.min(10000, targetDuration));

  restartBreathingWithCustomDuration();

  presenceLog.debug('Ferni EQ breath sync applied', {
    rate,
    targetDuration: presenceState.customBreathDuration,
    depth,
  });
}

/**
 * Reset breath sync to default
 */
export function resetBreathSync(): void {
  presenceState.customBreathDuration = 0;
  startBreathingAnimation();
  presenceLog.debug('Ferni EQ breath sync reset to default');
}
