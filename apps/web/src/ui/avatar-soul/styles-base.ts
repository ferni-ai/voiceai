/**
 * Avatar Soul Base Effect Styles (Design-Tokenized)
 *
 * @module avatar-soul/styles-base
 */

import { SOUL_TIMING } from './state.js';

const AVATAR_SOUL_BASE_BEFORE_GRAIN = `
    /* ========================================
       AVATAR SOUL - Pixar-Quality Life System
       ======================================== */

    /* Pupil System */
    .soul-pupil {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 20%;
      height: 20%;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      background: radial-gradient(
        circle,
        var(--color-background-primary) 0%,
        var(--color-background-secondary) 60%,
        transparent 100%
      );
      z-index: var(--z-docked);
      pointer-events: none;
      transform-origin: center center;
    }

    .pupil-inner {
      position: absolute;
      inset: 15%;
      border-radius: 50%;
      background: var(--cinematic-black-primary);
    }

    .pupil-reflection {
      position: absolute;
      top: 20%;
      left: 60%;
      width: 15%;
      height: 15%;
      border-radius: 50%;
      background: var(--color-border-strong);
      filter: blur(1px);
    }

    /* Iris Shimmer */
    .soul-iris-shimmer {
      position: absolute;
      inset: 5%;
      border-radius: 50%;
      pointer-events: none;
      z-index: var(--z-docked);
      --shimmer-intensity: 0.6;
    }

    .shimmer-highlight {
      position: absolute;
      width: 25%;
      height: 25%;
      border-radius: 50%;
      filter: blur(3px);
      opacity: var(--shimmer-intensity);
    }

    .shimmer-highlight.primary {
      top: 15%;
      left: 15%;
      background: radial-gradient(
        circle,
        color-mix(in srgb, var(--cinematic-text-hero) 50%, transparent) 0%,
        transparent 70%
      );
    }

    .shimmer-highlight.secondary {
      bottom: 20%;
      right: 20%;
      width: 15%;
      height: 15%;
      background: radial-gradient(
        circle,
        color-mix(in srgb, var(--cinematic-text-hero) 25%, transparent) 0%,
        transparent 70%
      );
    }

    .shimmer-ambient {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      opacity: var(--shimmer-intensity);
      background: radial-gradient(
        ellipse at 30% 30%,
        color-mix(in srgb, var(--cinematic-text-hero) 8%, transparent) 0%,
        transparent 50%
      );
    }

    /* Glow Bleed Layer - Halo effect when Ferni is speaking/emotional */
    .soul-glow-bleed {
      position: absolute;
      inset: -40%;
      animation: soulGlowPulse ${SOUL_TIMING.GLOW_PULSE_CYCLE}ms ease-in-out infinite alternate;
      border-radius: 50%;
      background: radial-gradient(
        circle,
        var(--persona-glow, var(--color-ferni-glow)) 0%,
        color-mix(in srgb, var(--persona-glow, var(--color-ferni-glow)) 50%, transparent) 30%,
        transparent 60%
      );
      opacity: 0.4;
      pointer-events: none;
      z-index: -1;
      transition: background var(--duration-deliberate) var(--ease-gentle);
    }

    /* Grain Overlay - Wabi-Sabi organic imperfection */
    .soul-grain-overlay {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      opacity: 0.04;
      pointer-events: none;
      z-index: var(--z-docked);
      background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E");
      background-size: 100px 100px;
      mix-blend-mode: overlay;
      animation: grainBreath var(--duration-ambient) var(--ease-ease-in-out) infinite;
    }

    @keyframes soulGlowPulse {
      from { scale: 1; }
      to { scale: 1.05; }
    }
`;

const AVATAR_SOUL_BASE_AFTER_GRAIN = `

    /* Warmth Bloom - Emotional warmth radiating outward */
    .soul-warmth-bloom {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: -3;
      opacity: 0;
      border-radius: 50%;
      background: radial-gradient(
        circle,
        var(--cinematic-glow-warm) 0%,
        color-mix(in srgb, var(--cinematic-glow-warm) 50%, transparent) 40%,
        transparent 70%
      );
    }

    .soul-warmth-bloom.active {
      animation: warmthBloom var(--duration-glacial) var(--ease-ease-out) forwards;
    }

    @keyframes warmthBloom {
      0% {
        transform: translate(-50%, -50%) scale(0.95);
        opacity: 0;
      }
      40% {
        transform: translate(-50%, -50%) scale(1.05);
        opacity: 0.4;
      }
      100% {
        transform: translate(-50%, -50%) scale(1.2);
        opacity: 0;
      }
    }

    /* Memory Spark */
    .soul-memory-spark {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: var(--z-dropdown);
      display: none;
    }

    .spark-core {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 30%;
      height: 30%;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      background: radial-gradient(
        circle,
        var(--color-natural-warm-amber-light) 0%,
        var(--color-natural-warm-amber) 50%,
        transparent 70%
      );
      filter: blur(2px);
    }

    .spark-ring {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 50%;
      height: 50%;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      border: 2px solid var(--color-natural-warm-amber-light);
      box-shadow: var(--shadow-glow);
    }

    .spark-particles {
      position: absolute;
      inset: 0;
    }

    .spark-particle {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 6px;
      height: 6px;
      background: var(--color-natural-warm-amber-light);
      border-radius: 50%;
      transform: translate(-50%, -50%);
      box-shadow: var(--shadow-glow);
    }

    /* Comfort Pulse */
    .soul-comfort-pulse {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: -2;
      display: none;
    }

    .pulse-ring {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 100%;
      height: 100%;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      background: radial-gradient(
        circle,
        transparent 30%,
        color-mix(in srgb, var(--color-jack-glow) 55%, transparent) 50%,
        transparent 70%
      );
    }

    /* Anticipation Ring */
    .soul-anticipation-ring {
      position: absolute;
      inset: -5%;
      border-radius: 50%;
      border: 2px solid var(--persona-primary, var(--color-ferni));
      opacity: 0;
      pointer-events: none;
      z-index: var(--z-docked);
    }
  `;

export function getAvatarSoulBaseStyles(grainBreathKeyframes: string): string {
  return `${AVATAR_SOUL_BASE_BEFORE_GRAIN}${grainBreathKeyframes}${AVATAR_SOUL_BASE_AFTER_GRAIN}`;
}
