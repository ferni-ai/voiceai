/**
 * Support Ferni Footer, Reduced Motion, Dark Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module support-ferni/styles-footer
 */

import type { SupportCssTokens } from './types.js';

export function getSupportFooterStyles(t: SupportCssTokens): string {
  return `    /* Footer */
    .support-ferni-footer {
      text-align: center;
      padding-top: var(--space-4, 16px);
      border-top: 1px solid var(--color-border-subtle);
    }

    .support-ferni-footer p {
      font-size: ${t.fs08125};
      color: var(--color-text-muted);
      margin: 0;
    }

    /* Spinner */
    .support-ferni-spinner {
      width: 20px;
      height: 20px;
      animation: support-ferni-spin ${t.durSpin} linear infinite;
    }

    @keyframes support-ferni-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }

    /* Reduced motion - disable all animations for accessibility */
    @media (prefers-reduced-motion: reduce) {
      .support-ferni-overlay,
      .support-ferni-card,
      .support-ferni-tier-card,
      .support-ferni-cost-item,
      .support-ferni-tip-btn,
      .support-ferni-plant-btn,
      .support-ferni-journey-btn {
        animation: none ${t.imp};
        transition: opacity ${t.durZero}, background ${t.durZero}, border-color ${t.durZero} ${t.imp};
        transform: none ${t.imp};
        opacity: 1 ${t.imp};
      }
      .support-ferni-spinner,
      .support-ferni-icon {
        animation: none ${t.imp};
      }
    }

    /* Dark theme */
    [data-theme="midnight"] .support-ferni-card {
      background: var(--color-background-elevated);
    }

    [data-theme="midnight"] .support-ferni-close {
      background: var(--color-background-secondary);
      color: var(--color-text-secondary);
    }

    [data-theme="midnight"] .support-ferni-tier-card,
    [data-theme="midnight"] .support-ferni-tip-btn {
      background: var(--color-background-secondary);
    }

    /* Responsive */
    @media (max-width: 480px) {
      .support-ferni-card {
        padding: var(--space-5, 20px);
        max-height: 85vh;
      }

      .support-ferni-title {
        font-size: ${t.fs15};
      }

      .support-ferni-tip-amounts {
        grid-template-columns: repeat(2, 1fr);
      }
    }
  `;
}
