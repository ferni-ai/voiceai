/**
 * Immersive mode, responsive breakpoints, and reduced-motion styles
 * for Mobile Delights UI.
 *
 * @module ui/mobile-delights/styles-immersive
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { MobileDelightsCssTokens } from './types.js';

export function getMobileDelightsImmersiveStyles(t: MobileDelightsCssTokens): string {
  return `

    /* Immersive mode overlay */
    .immersive-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-tooltip);
      pointer-events: none;
      opacity: 0;
      transition: opacity ${DURATION.SLOW}ms ease;
    }

    .immersive-overlay.active {
      opacity: 1;
      pointer-events: auto;
    }

    .immersive-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.bgPrimary};
      opacity: 0.95;
    }

    .immersive-close-hint {
      position: absolute;
      bottom: max(40px, env(safe-area-inset-bottom, 40px));
      left: 50%;
      transform: translateX(-50%);
      font-size: ${t.fs14};
      color: var(--color-text-muted);
      opacity: 0;
      animation: ${t.fadeInHintAnim};
    }

    @keyframes fadeInHint {
      to { opacity: 0.6; }
    }

    /* Immersive mode - avatar becomes hero */
    .immersive-avatar {
      position: fixed ${t.imp};
      top: 50% ${t.imp};
      left: 50% ${t.imp};
      transform: translate(-50%, -50%) ${t.imp};
      z-index: var(--z-tooltip) ${t.imp};
      width: min(240px, 100%) ${t.imp};
      height: 240px ${t.imp};
      transition: all ${DURATION.SLOW}ms ${EASING.EXPO_OUT};
    }

    .immersive-avatar #coachAvatar {
      width: 100% ${t.imp};
      height: 100% ${t.imp};
    }

    .immersive-avatar #avatarText {
      font-size: ${t.fs4r} ${t.imp};
    }

    .immersive-avatar #avatarRing {
      inset: -20px ${t.imp};
      border-width: 3px ${t.imp};
    }

    .immersive-avatar .ambient-glow {
      inset: -80px;
      opacity: 0.5 ${t.imp};
    }

    /* Immersive mode body styles */
    body.immersive-mode {
      overflow: hidden;
    }

    /* Mobile-specific refinements */
    @media (max-width: 480px) {
      .pull-indicator {
        bottom: -50px;
      }

      .pull-indicator__ring {
        width: 32px;
        height: 32px;
      }

      .pull-indicator__text {
        font-size: ${t.fs11};
      }

      .immersive-avatar {
        width: min(200px, 100%) ${t.imp};
        height: 200px ${t.imp};
      }

      .immersive-avatar #avatarText {
        font-size: ${t.fs35r} ${t.imp};
      }
    }

    /* Large mobile (390-430px) - bigger immersive avatar */
    @media (min-width: 390px) and (max-width: 480px) {
      .immersive-avatar {
        width: min(260px, 100%) ${t.imp};
        height: 260px ${t.imp};
      }

      .immersive-avatar #avatarText {
        font-size: ${t.fs45r} ${t.imp};
      }
    }

    /* Reduced motion - disable animations */
    @media (prefers-reduced-motion: reduce) {
      .ambient-glow {
        animation: none;
        opacity: 0.3 ${t.imp};
        transform: none ${t.imp};
      }

      #coachAvatar.tap-noticed,
      #coachAvatar.pull-activated {
        animation: none;
      }

      .immersive-avatar {
        transition: none;
      }
    }
  `;
}
