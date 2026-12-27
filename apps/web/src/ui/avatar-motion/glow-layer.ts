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

import { EASING, prefersReducedMotion, safeAnimate } from '../../config/animation-constants.js';
import { pauseWhileHidden } from '../hidden-animations.js';

const LAYER_CLASS = 'avatar-glow-layer';
const STYLE_ID = 'avatar-glow-layer-styles';

export type AvatarAtmosphereKind =
  'none' | 'golden_hour' | 'rain_shimmer' | 'late_amber' | 'morning_mist';

/**
 * Pure structural gate snapshot matching `PlayfulGateSnapshot` without
 * importing safety modules. Missing or non-`'none'` state fails closed.
 */
export interface AvatarAtmosphereGate {
  readonly state?: string;
  readonly suppressPlayfulSounds?: boolean;
  readonly suppressCelebrations?: boolean;
  readonly heavyCallSticky?: boolean;
  readonly sessionPlayfulness?: 'quiet' | 'subtle' | 'lively' | 'unfiltered';
}

export interface AvatarAtmosphereOptions {
  readonly atmosphere?: AvatarAtmosphereKind;
  readonly localHour?: number | null;
  readonly isRaining?: boolean;
  /** Feature flag (`AMBIENT_ROOM_WINKS`, default off). */
  readonly enabled?: boolean;
  readonly gate?: AvatarAtmosphereGate | null;
  /** Optional test override; defaults to `prefersReducedMotion()`. */
  readonly reducedMotion?: boolean;
}

const VALID_PLAYFULNESS = new Set<string>(['quiet', 'subtle', 'lively', 'unfiltered']);

/**
 * CSS design tokens for each weather/circadian atmosphere.
 * Uses existing light/dark WCAG-compliant design tokens (zero hardcoded colors).
 */
export const AVATAR_ATMOSPHERE_TOKENS: Readonly<
  Record<Exclude<AvatarAtmosphereKind, 'none'>, string>
> = {
  golden_hour: 'var(--color-semantic-warning)',
  rain_shimmer: 'var(--color-semantic-info)',
  late_amber: 'var(--color-natural-tea)',
  morning_mist: 'var(--color-accent-primary)',
};

export const AVATAR_GLOW_LAYER_CSS = `
.${LAYER_CLASS} {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--avatar-atmosphere-tint, white) 6.5%, transparent);
  mix-blend-mode: soft-light;
  opacity: 0.03;
  pointer-events: none;
  z-index: var(--z-docked);
}

@media (prefers-reduced-motion: reduce) {
  .${LAYER_CLASS}[data-atmosphere] {
    background: color-mix(in srgb, white 6.5%, transparent);
  }
}
`;

/** Fail-closed gate for avatar weather/circadian atmosphere tinting. */
export function atmosphereAllowed(gate: AvatarAtmosphereGate | null | undefined): boolean {
  if (!gate) return false;
  if (gate.state !== 'none') return false;
  if (gate.suppressPlayfulSounds === true) return false;
  if (gate.suppressCelebrations === true) return false;
  if (gate.heavyCallSticky === true) return false;
  if (gate.sessionPlayfulness !== undefined) {
    if (!VALID_PLAYFULNESS.has(gate.sessionPlayfulness)) return false;
    if (gate.sessionPlayfulness === 'quiet') return false;
  }
  return true;
}

/**
 * Resolve the subtle weather/circadian atmosphere kind.
 * Returns `'none'` when flag is off, gate fails closed, or reduced motion is active.
 */
export function resolveAvatarAtmosphere(options: AvatarAtmosphereOptions): AvatarAtmosphereKind {
  if (options.enabled !== true) return 'none';
  if (!atmosphereAllowed(options.gate)) return 'none';
  const reduced = options.reducedMotion ?? prefersReducedMotion();
  if (reduced) return 'none';

  if (options.atmosphere !== undefined) {
    return options.atmosphere;
  }
  if (options.isRaining === true) {
    return 'rain_shimmer';
  }
  const hour = options.localHour;
  if (typeof hour !== 'number' || !Number.isFinite(hour) || hour < 0 || hour >= 24) {
    return 'none';
  }
  if (hour >= 16.5 && hour < 18.5) return 'golden_hour';
  if (hour >= 22 || hour < 4) return 'late_amber';
  if (hour >= 5 && hour < 8) return 'morning_mist';
  return 'none';
}

/**
 * Apply or clear the subtle weather/circadian atmosphere tint on `avatar`'s glow layer.
 * Neutral (`'none'`) leaves or resets the layer to default white without mutating `:root`.
 */
export function applyAvatarAtmosphere(
  avatar: HTMLElement,
  options: AvatarAtmosphereOptions
): AvatarAtmosphereKind {
  const kind = resolveAvatarAtmosphere(options);
  const existing = avatar.querySelector<HTMLElement>(`:scope > .${LAYER_CLASS}`);

  if (kind === 'none') {
    if (existing) {
      existing.removeAttribute('data-atmosphere');
      existing.style.removeProperty('--avatar-atmosphere-tint');
    }
    return 'none';
  }

  const layer = existing ?? avatarGlowLayer(avatar);
  layer.setAttribute('data-atmosphere', kind);
  layer.style.setProperty('--avatar-atmosphere-tint', AVATAR_ATMOSPHERE_TOKENS[kind]);
  return kind;
}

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
