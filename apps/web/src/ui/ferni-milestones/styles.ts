/**
 * Ferni Milestones Verbatim Styles
 *
 * @module ferni-milestones/styles
 */

import type { MilestoneCssTokens } from './types.js';

export function injectMilestoneStyles(tokens: MilestoneCssTokens): void {
  if (document.getElementById('ferni-milestone-styles')) return;

  const style = document.createElement('style');
  style.id = 'ferni-milestone-styles';
  style.textContent = `
    .ferni-milestone {
      position: fixed;
      bottom: 100px;
      /* Centred with margins, not a transform: the animation sets transform */
      left: 0;
      right: 0;
      width: min(340px, calc(100vw - 2 * var(--space-4, 16px)));
      margin-inline: auto;
      z-index: var(--z-notification);
      pointer-events: none;
    }

    .ferni-milestone__glow {
      position: absolute;
      inset: -20px;
      background: radial-gradient(
        ellipse at center,
        color-mix(in srgb, ${tokens.accentRelationship} 15%, transparent) 0%,
        transparent 70%
      );
      border-radius: 50%;
      animation: ferni-milestone-glow ${tokens.glowDuration} ease-in-out infinite;
    }
    
    @supports not (background: color-mix(in srgb, red 50%, blue)) {
      .ferni-milestone__glow {
        background: radial-gradient(
          ellipse at center,
          ${tokens.glowFallback} 0%,
          transparent 70%
        );
      }
    }

    @keyframes ferni-milestone-glow {
      0%, 100% { opacity: 0.6; transform: scale(1); }
      50% { opacity: 0.3; transform: scale(1.1); }
    }

    .ferni-milestone__content {
      display: flex;
      align-items: center;
      gap: var(--space-4, 16px);
      padding: var(--space-4, 16px) var(--space-6, 24px);
      background: ${tokens.contentBg};
      border-radius: var(--radius-2xl, 20px);
      box-shadow: ${tokens.contentShadow};
      max-width: min(340px, 100%);
    }

    .ferni-milestone__icon {
      flex-shrink: 0;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
    }

    .ferni-milestone__icon svg {
      width: 22px;
      height: 22px;
    }

    .ferni-milestone__text {
      flex: 1;
      min-width: 0;
    }

    .ferni-milestone__message {
      margin: 0;
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-base, 1rem);
      font-weight: 500;
      color: ${tokens.msgColor};
      line-height: 1.4;
    }

    .ferni-milestone__subtitle {
      margin: var(--space-1, 4px) 0 0;
      font-size: var(--text-sm, 0.875rem);
      color: ${tokens.subColor};
    }

    /* Dark theme */
    [data-theme="midnight"] .ferni-milestone__content {
      background: ${tokens.darkContentBg};
    }

    [data-theme="midnight"] .ferni-milestone__message {
      color: ${tokens.darkMsgColor};
    }

    [data-theme="midnight"] .ferni-milestone__subtitle {
      color: ${tokens.darkSubColor};
    }

    /* Mobile */
    @media (max-width: 480px) {
      .ferni-milestone {
        bottom: 80px;
        left: var(--space-4, 16px);
        right: var(--space-4, 16px);
        width: auto;
      }

      .ferni-milestone__content {
        max-width: none;
      }
    }

    /* Reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .ferni-milestone__glow {
        animation: none;
      }
    }
  `;

  document.head.appendChild(style);
}
