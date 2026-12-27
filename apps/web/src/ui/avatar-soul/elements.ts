/**
 * Avatar Soul Visual DOM Element Builders
 *
 * Creates and cleans up the visual effect layers attached to the avatar.
 *
 * @module avatar-soul/elements
 */

import { createLogger } from '../../utils/logger.js';
import { soulDom } from './state.js';

const log = createLogger('AvatarSoul');

const ORPHAN_SELECTORS = [
  '.soul-pupil',
  '.soul-iris-shimmer',
  '.soul-glow-bleed',
  '.soul-grain-overlay',
  '.soul-memory-spark',
  '.soul-comfort-pulse',
  '.soul-anticipation-ring',
  '.soul-growth-celebration',
  '.soul-warmth-bloom',
  '#avatar-soul-styles',
] as const;

/** Clean up orphaned elements from HMR hot reloads or prior sessions. */
export function cleanupOrphanedElements(): void {
  ORPHAN_SELECTORS.forEach((selector) => {
    document.querySelectorAll(selector).forEach((el) => el.remove());
  });
}

/** Create the emotional glow bleed layer behind the avatar. */
export function createGlowBleedLayer(): void {
  if (!soulDom.avatarContainer) return;

  const el = document.createElement('div');
  el.className = 'soul-glow-bleed';
  soulDom.avatarContainer.insertBefore(el, soulDom.avatarContainer.firstChild);
  soulDom.glowBleedElement = el;
  log.debug('Glow bleed layer created');
}

/** Create the organic wabi-sabi grain overlay. */
export function createGrainOverlay(): void {
  if (!soulDom.avatarElement) return;

  const el = document.createElement('div');
  el.className = 'soul-grain-overlay';
  soulDom.avatarElement.appendChild(el);
  soulDom.grainOverlay = el;
  log.debug('Grain overlay created');
}

/** Create the golden memory spark effect element. */
export function createMemorySparkEffect(): void {
  if (!soulDom.avatarContainer) return;

  const el = document.createElement('div');
  el.className = 'soul-memory-spark';
  el.innerHTML = `
    <div class="spark-core"></div>
    <div class="spark-ring"></div>
    <div class="spark-particles">
      ${Array(6).fill('<div class="spark-particle"></div>').join('')}
    </div>
  `;
  soulDom.avatarContainer.appendChild(el);
  soulDom.memorySparkElement = el;
  log.debug('Memory spark created');
}

/** Create the slow, warm comfort pulse rings. */
export function createComfortPulseEffect(): void {
  if (!soulDom.avatarContainer) return;

  const el = document.createElement('div');
  el.className = 'soul-comfort-pulse';
  el.innerHTML = `
    <div class="pulse-ring pulse-ring-1"></div>
    <div class="pulse-ring pulse-ring-2"></div>
    <div class="pulse-ring pulse-ring-3"></div>
  `;
  soulDom.avatarContainer.appendChild(el);
  soulDom.comfortPulseElement = el;
  log.debug('Comfort pulse created');
}

/** Create the subtle anticipation ring around the avatar. */
export function createAnticipationRing(): void {
  if (!soulDom.avatarElement) return;

  const el = document.createElement('div');
  el.className = 'soul-anticipation-ring';
  soulDom.avatarElement.appendChild(el);
  soulDom.anticipationRing = el;
  log.debug('Anticipation ring created');
}

/** Create the growth celebration burst element. */
export function createGrowthCelebration(): void {
  if (!soulDom.avatarContainer) return;

  const el = document.createElement('div');
  el.className = 'soul-growth-celebration';
  el.innerHTML = `
    <div class="growth-burst"></div>
    <div class="growth-sparkles">
      ${Array(8).fill('<div class="growth-sparkle"></div>').join('')}
    </div>
    <div class="growth-ring"></div>
  `;
  soulDom.avatarContainer.appendChild(el);
  soulDom.growthCelebrationElement = el;
  log.debug('Growth celebration created');
}

/** Create the warmth bloom aura behind the avatar. */
export function createWarmthBloom(): void {
  if (!soulDom.avatarContainer) return;

  const el = document.createElement('div');
  el.className = 'soul-warmth-bloom';
  soulDom.avatarContainer.insertBefore(el, soulDom.avatarContainer.firstChild);
  soulDom.warmthBloomElement = el;
  log.debug('Warmth bloom created');
}
