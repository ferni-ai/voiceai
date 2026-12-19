/**
 * Avatar Soul Growth, Circadian, Reduced-Motion & Light Theme Styles
 *
 * @module avatar-soul/styles-themes
 */

const AVATAR_SOUL_THEME_STYLES = `
    /* Growth Celebration */
    .soul-growth-celebration {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 200%;
      height: 200%;
      pointer-events: none;
      z-index: var(--z-dropdown);
      display: none;
    }

    .growth-burst {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 50%;
      height: 50%;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      background: radial-gradient(
        circle,
        var(--color-natural-warm-amber) 0%,
        var(--cinematic-glow-warm) 40%,
        transparent 70%
      );
    }

    .growth-ring {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 30%;
      height: 30%;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      border: 3px solid var(--color-natural-warm-amber);
    }

    .growth-sparkles {
      position: absolute;
      inset: 0;
    }

    .growth-sparkle {
      position: absolute;
      top: 50%;
      left: 50%;
      width: 8px;
      height: 8px;
      background: var(--color-natural-warm-amber-light);
      border-radius: 50%;
      transform: translate(-50%, -50%);
      box-shadow: var(--shadow-glow);
    }

    /* Relationship Warmth Variables */
    .avatar-container {
      --relationship-warmth: 0.3;
      --warmth-hue: 120;
      --breath-duration: var(--duration-ambient-slow);
      --glow-intensity: 0.3;
    }

    .avatar-container[style*="--relationship-warmth"] {
      --persona-glow: hsla(
        var(--warmth-hue, 120),
        30%,
        40%,
        calc(0.3 + var(--relationship-warmth) * 0.2)
      );
    }

    /* Circadian awareness */
    [data-circadian="lateNight"] .avatar-container,
    [data-circadian="deepNight"] .avatar-container {
      --breath-duration: calc(var(--breath-duration, var(--duration-ambient-slow)) * 1.3);
      filter: sepia(0.05);
    }

    [data-circadian="lateNight"] .soul-glow-bleed,
    [data-circadian="deepNight"] .soul-glow-bleed {
      opacity: calc(var(--glow-intensity, 0.3) * 0.8);
    }

    [data-circadian="morning"] .avatar-container {
      --breath-duration: calc(var(--breath-duration, var(--duration-ambient-slow)) * 0.9);
    }

    [data-circadian="morning"] .soul-glow-bleed {
      opacity: calc(var(--glow-intensity, 0.3) * 1.1);
    }

    [data-circadian="evening"] .avatar-container,
    [data-circadian="night"] .avatar-container {
      filter: sepia(0.02);
    }

    /* Relationship depth */
    [data-relationship-stage="established"] .avatar-container,
    [data-relationship-stage="deep-partnership"] .avatar-container {
      --breath-duration: calc(var(--breath-duration, var(--duration-ambient-slow)) * 1.15);
    }

    [data-relationship-stage="deep-partnership"] .soul-glow-bleed {
      opacity: calc(var(--glow-intensity, 0.3) * 1.2);
    }

    /* Reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .soul-iris-shimmer,
      .soul-grain-overlay,
      .soul-memory-spark,
      .soul-comfort-pulse,
      .soul-anticipation-ring,
      .soul-growth-celebration {
        display: none;
        opacity: 0;
        visibility: hidden;
        animation: none;
      }

      .soul-glow-bleed {
        animation: none;
        transition: none;
      }

      .soul-pupil {
        transition: transform var(--duration-slow) var(--ease-ease-out);
      }
    }

    /* Light theme adjustments */
    [data-theme="light"] .soul-pupil,
    [data-theme="zen"] .soul-pupil {
      background: radial-gradient(
        circle,
        var(--color-natural-ink) 0%,
        var(--color-natural-ink-light) 60%,
        transparent 100%
      );
    }

    [data-theme="light"] .pupil-inner,
    [data-theme="zen"] .pupil-inner {
      background: var(--color-text-primary);
    }

    [data-theme="light"] .soul-grain-overlay,
    [data-theme="zen"] .soul-grain-overlay {
      opacity: 0.03;
      mix-blend-mode: multiply;
    }
  `;

export function getAvatarSoulThemeStyles(): string {
  return AVATAR_SOUL_THEME_STYLES;
}
