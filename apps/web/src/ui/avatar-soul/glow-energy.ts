/**
 * Avatar Soul Glow Bleed, Anticipation, Energy & Relationship Warmth
 *
 * @module avatar-soul/glow-energy
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EmotionId } from '../../emotion/emotion-state.js';
import { gsap } from '../../utils/gsap-setup.js';
import { createLogger } from '../../utils/logger.js';
import { ferniExpressions } from '../ferni-expressions.ui.js';
import { pupilRespondToEmotion } from './gaze-pupil.js';
import {
  GLOW_BLEED_MAX_RADIUS,
  GLOW_COLORS,
  PUPIL_SIZES,
  SOUL_TIMING,
  soulDom,
  soulHandles,
  soulState,
  trackedTimeout,
} from './state.js';

const log = createLogger('AvatarSoul');

function halfOpacityColor(color: string): string {
  if (/[\d.]+\)$/.test(color)) {
    return color.replace(/[\d.]+\)$/, (match) => `${parseFloat(match) * 0.5})`);
  }
  return `color-mix(in srgb, ${color} 50%, transparent)`;
}

/**
 * Set the emotional glow bleed amount.
 * Animates scale and opacity only (never width/height) to avoid layout thrash.
 */
export function setGlowBleed(amount: number, color?: string): void {
  if (!soulDom.glowBleedElement || soulState.reducedMotion) return;

  const clampedAmount = Math.max(0, Math.min(1, amount));
  soulState.glow.bleedAmount = clampedAmount;
  if (color) soulState.glow.color = color;

  const radius = soulState.glow.baseRadius + clampedAmount * 50;
  const bleedScale = radius / GLOW_BLEED_MAX_RADIUS;
  const opacity = 0.3 + clampedAmount * 0.4;

  soulHandles.glowTimeline?.kill();
  const glTl = gsap.timeline();
  soulHandles.glowTimeline = glTl;

  if (clampedAmount > 0.3) {
    glTl.to(soulDom.glowBleedElement, {
      scale: bleedScale * 0.95,
      duration: 0.1,
      ease: 'power2.in',
    });
  }

  const colorWithHalfOpacity = halfOpacityColor(soulState.glow.color);

  glTl.set(
    soulDom.glowBleedElement,
    {
      background: `radial-gradient(circle, ${soulState.glow.color} 0%, ${colorWithHalfOpacity} 30%, transparent 60%)`,
    },
    0
  );
  glTl.to(soulDom.glowBleedElement, {
    opacity,
    scale: bleedScale,
    duration: SOUL_TIMING.GLOW_BLEED_TRANSITION / 1000,
    ease: EASING.SPRING_GENTLE,
  });

  log.debug('Glow bleed set:', clampedAmount);
}

/** Respond to emotion with appropriate glow. */
export function glowRespondToEmotion(emotion: EmotionId, intensity: number = 0.7): void {
  const emotionToGlow: Record<string, { color: string; bleed: number }> = {
    neutral: { color: GLOW_COLORS.NEUTRAL, bleed: 0 },
    happy: { color: GLOW_COLORS.WARM, bleed: 0.3 },
    excited: { color: GLOW_COLORS.EXCITED, bleed: 0.6 },
    curious: { color: GLOW_COLORS.NEUTRAL, bleed: 0.2 },
    thinking: { color: GLOW_COLORS.CALM, bleed: 0.1 },
    calm: { color: GLOW_COLORS.CALM, bleed: 0.2 },
    sad: { color: GLOW_COLORS.CONCERNED, bleed: 0.2 },
    empathetic: { color: GLOW_COLORS.WARM, bleed: 0.4 },
    warm: { color: GLOW_COLORS.WARM, bleed: 0.35 },
    proud: { color: GLOW_COLORS.WARM, bleed: 0.5 },
    celebrating: { color: GLOW_COLORS.EXCITED, bleed: 0.7 },
    attentive: { color: GLOW_COLORS.NEUTRAL, bleed: 0.15 },
    holdingSpace: { color: GLOW_COLORS.PROTECTIVE, bleed: 0.3 },
    accompanying: { color: GLOW_COLORS.PROTECTIVE, bleed: 0.35 },
  };

  const glowConfig = emotionToGlow[emotion] || { color: GLOW_COLORS.NEUTRAL, bleed: 0 };
  setGlowBleed(glowConfig.bleed * intensity, glowConfig.color);
}

/** Play the anticipation shimmer before an expression change. */
export function playAnticipation(
  targetEmotion: EmotionId,
  leadTime: number = SOUL_TIMING.ANTICIPATION_LEAD_TIME
): void {
  if (!soulDom.anticipationRing || soulState.reducedMotion) return;

  soulState.anticipationActive = true;

  const emotionColors: Record<string, string> = {
    happy: GLOW_COLORS.WARM,
    excited: GLOW_COLORS.EXCITED,
    sad: GLOW_COLORS.CONCERNED,
    empathetic: GLOW_COLORS.PROTECTIVE,
    curious: GLOW_COLORS.NEUTRAL,
    default: GLOW_COLORS.NEUTRAL,
  };

  const color = emotionColors[targetEmotion] || emotionColors.default;

  gsap
    .timeline({
      onComplete: () => {
        soulState.anticipationActive = false;
      },
    })
    .set(soulDom.anticipationRing, { opacity: 0, scale: 0.8, borderColor: color })
    .to(soulDom.anticipationRing, {
      opacity: 0.7,
      scale: 1.05,
      duration: leadTime / 1000,
      ease: 'power2.out',
    })
    .to(soulDom.anticipationRing, {
      opacity: 0,
      scale: 1.15,
      duration: SOUL_TIMING.ANTICIPATION_SHIMMER_DURATION / 1000,
      ease: 'power2.in',
    });

  log.debug('Anticipation played for:', targetEmotion);
}

/** Wrap expression changes with anticipation. */
export function setExpressionWithAnticipation(
  emotion: EmotionId,
  duration: number = DURATION.SLOW
): void {
  playAnticipation(emotion);

  trackedTimeout(() => {
    const expressionMap: Record<string, Parameters<typeof ferniExpressions.setExpression>[0]> = {
      happy: 'happy',
      excited: 'excited',
      curious: 'curious',
      thinking: 'thinking',
      calm: 'empathetic',
      sad: 'sad',
      empathetic: 'empathetic',
      warm: 'warm',
      proud: 'proud',
      celebrating: 'celebrating',
    };

    const expression = expressionMap[emotion] || 'neutral';
    ferniExpressions.setExpression(expression, duration);
    pupilRespondToEmotion(emotion);
    glowRespondToEmotion(emotion);
  }, SOUL_TIMING.ANTICIPATION_LEAD_TIME);
}

/** Set the detected user energy level from voice analysis. */
export function setUserEnergy(energy: number): void {
  soulState.energy.userEnergy = Math.max(0, Math.min(1, energy));
  soulState.energy.targetLevel =
    soulState.energy.userEnergy * soulState.energy.matchStrength +
    soulState.energy.level * (1 - soulState.energy.matchStrength);
}

/** Update avatar energy to match user. */
export function updateEnergyMatching(): void {
  if (soulState.reducedMotion) return;

  soulState.energy.level +=
    (soulState.energy.targetLevel - soulState.energy.level) * SOUL_TIMING.ENERGY_MATCH_SMOOTHING;

  const breathingSpeed = 4000 + (1 - soulState.energy.level) * 3000;
  const glowIntensity = 0.3 + soulState.energy.level * 0.3;

  if (soulDom.avatarContainer) {
    soulDom.avatarContainer.style.setProperty('--breath-duration', `${breathingSpeed}ms`);
    soulDom.avatarContainer.style.setProperty('--glow-intensity', `${glowIntensity}`);
  }
}

/** Apply relationship warmth to avatar's default state. */
function applyRelationshipWarmth(): void {
  if (!soulDom.avatarContainer) return;

  const warmth = soulState.relationship.warmth;
  const baseHue = 120;
  const warmHue = 45;
  const hue = baseHue - warmth * (baseHue - warmHue);

  soulDom.avatarContainer.style.setProperty('--relationship-warmth', `${warmth}`);
  soulDom.avatarContainer.style.setProperty('--warmth-hue', `${hue}`);

  if (warmth > 0.5) {
    soulState.pupil.targetSize = PUPIL_SIZES.INTERESTED;
  }
}

function saveRelationshipState(): void {
  try {
    localStorage.setItem('ferni_relationship', JSON.stringify(soulState.relationship));
  } catch {
    log.warn('Failed to save relationship state');
  }
}

/** Load relationship state from localStorage. */
export function loadRelationshipState(): void {
  try {
    const saved = localStorage.getItem('ferni_relationship');
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<typeof soulState.relationship>;
      soulState.relationship = { ...soulState.relationship, ...parsed };
      applyRelationshipWarmth();
      log.debug('Relationship state loaded, warmth:', soulState.relationship.warmth);
    }
  } catch {
    log.warn('Failed to load relationship state');
  }
}

/** Update relationship state based on interaction. */
export function recordInteraction(depth: number = 0.5): void {
  soulState.relationship.totalInteractions++;
  soulState.relationship.depth = (soulState.relationship.depth + depth) / 2;
  soulState.relationship.lastInteraction = Date.now();

  const warmthGain = 0.01 + depth * 0.02;
  soulState.relationship.warmth = Math.min(1, soulState.relationship.warmth + warmthGain);

  applyRelationshipWarmth();
  saveRelationshipState();
  log.debug('Interaction recorded, warmth:', soulState.relationship.warmth);
}
