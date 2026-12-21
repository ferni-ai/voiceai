/**
 * Music Dashboard Loading Spinner, Music Sources & Responsive Styles
 *
 * @module music-dashboard/styles-sources
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { MusicDashboardCssTokens } from './types.js';

export function getMusicSourcesStyles(tokens: MusicDashboardCssTokens): string {
  return `      .music-dashboard__loading-spinner {
        width: 40px;
        height: 40px;
        border: 3px solid var(--color-border-subtle);
        border-top-color: var(--color-text-secondary);
        border-radius: var(--radius-full);
        animation: music-dashboard-spin ${tokens.spinDuration} linear infinite;
        margin-bottom: var(--space-4);
      }

      @keyframes music-dashboard-spin {
        to { transform: rotate(360deg); }
      }

      /* Music Sources Section */
      .music-sources {
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl);
        padding: var(--space-4);
      }

      .music-sources__grid {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        margin-bottom: var(--space-4);
      }

      .music-sources__item {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3);
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg);
        border: var(--glass-border-subtle);
        transition: border-color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .music-sources__item--connected {
        border-color: var(--persona-text);
        background: linear-gradient(135deg,
          var(--persona-tint),
          var(--color-background-elevated)
        );
      }

      .music-sources__icon {
        width: 24px;
        height: 24px;
        color: var(--color-text-secondary);
        flex-shrink: 0;
      }

      .music-sources__icon--apple {
        color: var(--color-semantic-error);
      }

      .music-sources__info {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--space-0_5);
      }

      .music-sources__name {
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-base);
        color: var(--color-text-primary);
      }

      .music-sources__detail {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .music-sources__status {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        display: flex;
        align-items: center;
        gap: var(--space-1);
      }

      .music-sources__status--connected {
        color: var(--persona-text);
      }

      .music-sources__status svg {
        width: 14px;
        height: 14px;
      }

      .music-sources__connect-btn {
        display: flex;
        align-items: center;
        gap: var(--space-1);
        padding: var(--space-2) var(--space-3);
        background: var(--color-background-elevated);
        color: var(--persona-text);
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-xs);
        border: 1px solid var(--persona-primary);
        border-radius: var(--radius-full);
        cursor: pointer;
        transition: background ${DURATION.FAST}ms ${EASING.STANDARD},
                    color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .music-sources__connect-btn:hover {
        background: var(--persona-primary);
        color: var(--color-text-inverse);
      }

      .music-sources__connect-btn svg {
        width: 14px;
        height: 14px;
      }

      /* Dark theme - uses CSS variables which auto-switch via [data-theme="midnight"] */

      /* Mobile */
      @media (max-width: 480px) {
        .music-dashboard__card {
          width: 100%;
          max-width: none;
          max-height: 100vh;
          border-radius: var(--radius-xl) var(--radius-xl) 0 0;
          margin-top: auto;
        }

        .music-dashboard__stats-grid {
          grid-template-columns: repeat(2, 1fr);
        }
      }
    `;
}
