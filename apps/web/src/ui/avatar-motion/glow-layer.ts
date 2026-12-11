/**
 * Avatar glow pulse: the "heartbeat" under the breathing.
 *
 * It used to be an infinite WAAPI `filter: brightness() saturate()` loop on
 * #coachAvatar. A filter animation repaints the whole avatar every frame, on
 * the main thread, forever at idle. Now a white `soft-light` layer over the
 * avatar fades in and out: only its opacity animates, which the compositor
 * runs without the main thread. Measured on the idle avatar, the peak lifts
 * brightness as much as the old filter did; it adds no saturation (the old
 * peak added 8%).
 *
 * @module ui/avatar-motion/glow-layer
 */

import { EASING, safeAnimate } from '../../config/animation-constants.js';
import { pauseWhileHidden } from '../hidden-animations.js';

const LAYER_CLASS = 'avatar-glow-layer';
const STYLE_ID = 'avatar-glow-layer-styles';

export const AVATAR_GLOW_LAYER_CSS = `
.${LAYER_CLASS} {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: color-mix(in srgb, white 6.5%, transparent);
  mix-blend-mode: soft-light;
  opacity: 0.03;
  pointer-events: none;
  z-index: var(--z-docked);
}
`;

/**
 * Opacity per keyframe offset: same soft-light brightness curve (0.2% to 6.5% white),
 * scaled onto a 6.5% tint so the layer stays visible to the compositor and never trips
 * hidden-animation detectors while actively pulsing.
 */
const GLOW_KEYFRAMES: Keyframe[] = [
  { opacity: 0.03, offset: 0 },
  { opacity: 0.62, offset: 0.4 },
  { opacity: 1, offset: 0.5 },
  { opacity: 0.42, offset: 0.7 },
  { opacity: 0.03, offset: 1 },
];

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = AVATAR_GLOW_LAYER_CSS;
  document.head.appendChild(style);
}

/** The glow layer inside `avatar`, created on first use. */
export function avatarGlowLayer(avatar: HTMLElement): HTMLElement {
  const existing = avatar.querySelector<HTMLElement>(`:scope > .${LAYER_CLASS}`);
  if (existing) return existing;
  ensureStyles();
  const layer = document.createElement('div');
  layer.className = LAYER_CLASS;
  layer.setAttribute('aria-hidden', 'true');
  avatar.appendChild(layer);
  return layer;
}

/** Start the infinite glow pulse; pauses automatically while hidden/inactive and cleans up on cancel. */
export function startAvatarGlowPulse(avatar: HTMLElement, duration: number): Animation {
  const animation = safeAnimate(avatarGlowLayer(avatar), GLOW_KEYFRAMES, {
    duration,
    iterations: Infinity,
    easing: EASING.GENTLE,
    fill: 'both',
  });
  return pauseWhileHidden(avatar, animation);
}
