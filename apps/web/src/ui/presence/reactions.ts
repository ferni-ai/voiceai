/**
 * Presence UI Pixar Reactions & Character Expressions
 *
 * Anticipation + Action + Follow-through reaction animations (nod, shake,
 * bounce, pulse) plus curious tilt, joy, and attentive lean expressions.
 *
 * @module presence/reactions
 */

import { ANIMATION_PRESET, DURATION, EASING } from '../../config/animation-constants.js';
import { crisisAffectAllows } from '../face/crisis-face-hold.js';
import { presenceState } from './state.js';

const REACTION_KEYFRAMES: Record<string, Keyframe[]> = {
  // NOD - Like WALL-E acknowledging understanding
  nod: [
    { transform: 'translateY(-2px) scaleY(0.97) scaleX(1.02)', offset: 0 },
    { transform: 'translateY(-3px) scaleY(0.96) scaleX(1.03)', offset: 0.1 },
    { transform: 'translateY(6px) scaleY(1.04) scaleX(0.97)', offset: 0.25 },
    { transform: 'translateY(8px) scaleY(0.94) scaleX(1.04)', offset: 0.35 },
    { transform: 'translateY(2px) scaleY(1.02) scaleX(0.99)', offset: 0.5 },
    { transform: 'translateY(4px) scaleY(1.01) scaleX(0.99)', offset: 0.65 },
    { transform: 'translateY(3px) scaleY(0.99) scaleX(1.01)', offset: 0.75 },
    { transform: 'translateY(0) scaleY(1) scaleX(1)', offset: 1 },
  ],
  // SHAKE - Gentle disagreement with personality
  shake: [
    { transform: 'rotate(1deg) scaleX(0.99)', offset: 0 },
    { transform: 'rotate(2deg) scaleX(0.98)', offset: 0.08 },
    { transform: 'rotate(-5deg) scaleX(1.02) skewX(-1deg)', offset: 0.2 },
    { transform: 'rotate(0deg) scaleX(0.98)', offset: 0.3 },
    { transform: 'rotate(4deg) scaleX(1.01) skewX(0.5deg)', offset: 0.4 },
    { transform: 'rotate(0deg) scaleX(0.99)', offset: 0.5 },
    { transform: 'rotate(-2.5deg) scaleX(1.005)', offset: 0.6 },
    { transform: 'rotate(1deg) scaleX(0.998)', offset: 0.75 },
    { transform: 'rotate(-0.5deg)', offset: 0.88 },
    { transform: 'rotate(0deg) scaleX(1) skewX(0deg)', offset: 1 },
  ],
  // BOUNCE - Luxo Jr. excited hop!
  bounce: [
    { transform: 'translateY(3px) scaleY(0.92) scaleX(1.06)', offset: 0 },
    { transform: 'translateY(5px) scaleY(0.88) scaleX(1.08)', offset: 0.12 },
    { transform: 'translateY(-12px) scaleY(1.12) scaleX(0.92)', offset: 0.3 },
    { transform: 'translateY(-15px) scaleY(1.08) scaleX(0.94)', offset: 0.4 },
    { transform: 'translateY(-14px) scaleY(1.06) scaleX(0.95)', offset: 0.45 },
    { transform: 'translateY(-6px) scaleY(1.1) scaleX(0.93)', offset: 0.55 },
    { transform: 'translateY(4px) scaleY(0.86) scaleX(1.1)', offset: 0.65 },
    { transform: 'translateY(-4px) scaleY(1.04) scaleX(0.97)', offset: 0.75 },
    { transform: 'translateY(2px) scaleY(0.97) scaleX(1.02)', offset: 0.85 },
    { transform: 'translateY(0) scaleY(1) scaleX(1)', offset: 1 },
  ],
  // PULSE - Attention/acknowledgment with warmth
  pulse: [
    { transform: 'scale(1)', offset: 0 },
    { transform: 'scale(1.08)', offset: 0.15 },
    { transform: 'scale(1.12)', offset: 0.25 },
    { transform: 'scale(0.96)', offset: 0.45 },
    { transform: 'scale(1.03)', offset: 0.6 },
    { transform: 'scale(0.99)', offset: 0.8 },
    { transform: 'scale(1)', offset: 1 },
  ],
};

/**
 * Play a character-quality reaction with anticipation.
 */
export function react(type: 'nod' | 'shake' | 'bounce' | 'pulse'): void {
  if (!presenceState.avatarContainer || (type === 'bounce' && !crisisAffectAllows('squash'))) {
    return;
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const keyframes = REACTION_KEYFRAMES[type];
  if (!keyframes) return;

  const durations: Record<string, number> = {
    nod: ANIMATION_PRESET.REACTION_DELIBERATE.duration + DURATION.MICRO,
    shake: ANIMATION_PRESET.REACTION_DRAMATIC.duration,
    bounce: ANIMATION_PRESET.REACTION_DRAMATIC.duration + DURATION.FAST,
    pulse: ANIMATION_PRESET.REACTION_QUICK.duration + DURATION.MICRO,
  };

  const animation = presenceState.avatarContainer.animate(keyframes, {
    duration: durations[type] ?? DURATION.DELIBERATE,
    easing: EASING.SPRING, // Bouncy spring
    fill: 'forwards',
    composite: 'add', // Layer on top of breathing
  });

  animation.onfinish = () => {
    // Animation complete
  };
}

/** Nod animation (agreement) - Like WALL-E acknowledging */
export function nod(): void {
  react('nod');
}

/** Shake animation (gentle disagreement) */
export function shake(): void {
  react('shake');
}

/** Bounce animation (Luxo Jr. excited hop!) */
export function bounce(): void {
  react('bounce');
}

/** Pulse animation (attention/acknowledgment) */
export function pulse(): void {
  react('pulse');
}

/** WALL-E curious tilt - examining something interesting */
export function curiousTilt(): void {
  if (!presenceState.avatarContainer) return;

  presenceState.avatarContainer.animate(
    [
      { transform: 'rotate(0deg)', offset: 0 },
      { transform: 'rotate(-4deg) translateX(-2px)', offset: 0.3 },
      { transform: 'rotate(3deg) translateX(1px)', offset: 0.6 },
      { transform: 'rotate(0deg)', offset: 1 },
    ],
    {
      duration: DURATION.CELEBRATION,
      easing: EASING.SPRING,
    }
  );
}

/** Joy expression - warm, happy glow */
export function joy(): void {
  if (
    !presenceState.avatarContainer ||
    !presenceState.avatarElement ||
    !crisisAffectAllows('sparkle')
  ) {
    return;
  }

  presenceState.avatarElement.animate(
    [
      { filter: 'brightness(1) saturate(1)', offset: 0 },
      { filter: 'brightness(1.15) saturate(1.2)', offset: 0.3 },
      { filter: 'brightness(1.1) saturate(1.15)', offset: 0.5 },
      { filter: 'brightness(1)', offset: 1 },
    ],
    {
      duration: DURATION.DRAMATIC,
      easing: EASING.SPRING,
    }
  );

  bounce();
}

/** Attentive lean - like WALL-E focusing on something */
export function attentiveLean(): void {
  if (!presenceState.avatarContainer) return;

  presenceState.avatarContainer.animate(
    [
      { transform: 'scale(1) translateY(0)', offset: 0 },
      { transform: 'scale(1.02) translateY(-2px) rotate(2deg)', offset: 0.4 },
      { transform: 'scale(1.015) translateY(-1px) rotate(1deg)', offset: 0.7 },
      { transform: 'scale(1) translateY(0) rotate(0deg)', offset: 1 },
    ],
    {
      duration: DURATION.DELIBERATE,
      easing: EASING.SPRING,
    }
  );
}
