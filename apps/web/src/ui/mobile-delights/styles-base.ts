/**
 * Tilt, tap-noticed, pull-to-connect, and ambient glow styles for Mobile Delights UI.
 *
 * @module ui/mobile-delights/styles-base
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { MobileDelightsCssTokens } from './types.js';

export function getMobileDelightsBaseStyles(t: MobileDelightsCssTokens): string {
  return `
    /* ========================================================================
       MOBILE DELIGHTS - Magical Interactions
       ======================================================================== */

    /* Tilt parallax enabled state */
    .avatar-container.tilt-enabled {
      /* Smooth transitions for tilt-based movement */
    }

    .avatar-container.tilt-enabled #coachAvatar,
    .avatar-container.tilt-enabled #avatarRing {
      transition: none; /* JS handles movement */
    }

    /* Tap noticed animation */
    #coachAvatar.tap-noticed {
      animation: tapNoticed ${DURATION.FAST}ms ${EASING.SPRING};
    }

    @keyframes tapNoticed {
      0% { transform: scale(1); }
      50% { transform: scale(1.03); }
      100% { transform: scale(1); }
    }

    /* Pull-to-connect indicator */
    .pull-indicator {
      position: absolute;
      bottom: -60px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.FAST}ms ease, transform ${DURATION.FAST}ms ease;
      z-index: var(--z-docked);
    }

    .pull-indicator__ring {
      width: 40px;
      height: 40px;
      border: 2px solid ${t.personaPrimary};
      border-radius: 50%;
      opacity: 0.5;
      transition: all ${DURATION.FAST}ms ease;
    }

    .pull-indicator.ready .pull-indicator__ring {
      border-color: ${t.success};
      box-shadow: ${t.readyRingShadow};
      opacity: 1;
    }

    .pull-indicator__text {
      font-size: ${t.fs12};
      color: var(--color-text-secondary);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      white-space: nowrap;
    }

    .pull-indicator.ready .pull-indicator__text {
      color: ${t.success};
    }

    /* Pull activated celebration */
    #coachAvatar.pull-activated {
      animation: pullActivated ${DURATION.MODERATE}ms ${EASING.SPRING};
    }

    @keyframes pullActivated {
      0% { transform: scale(1.08); filter: brightness(1); }
      50% { transform: scale(1.12); filter: brightness(1.2); }
      100% { transform: scale(1); filter: brightness(1); }
    }

    /* Ambient glow breathing */
    .ambient-glow {
      position: absolute;
      inset: -30px;
      border-radius: 50%;
      background: radial-gradient(
        circle,
        ${t.personaGlow} 0%,
        transparent 70%
      );
      pointer-events: none;
      z-index: -1;
      opacity: 0.3;
      transform: scale(1);
    }`;
}
