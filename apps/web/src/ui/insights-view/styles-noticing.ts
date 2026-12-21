/**
 * Insights View Noticing & Chapter Styles
 *
 * Verbatim CSS for the noticing and life chapter sections.
 *
 * @module insights-view/styles-noticing
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

export function getInsightsNoticingStyles(): string {
  return `
      /* ========================================
         NOTICING SECTION - The superhuman part
         ======================================== */

      .insights-notices {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .insights-notice {
        display: flex;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg, 1rem);
        border: 1px solid var(--color-border-subtle);
        opacity: 0;
        transform: translateX(-8px);
        animation: insightsNoticeEnter ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
      }

      @keyframes insightsNoticeEnter {
        to {
          opacity: 1;
          transform: translateX(0);
        }
      }

      .insights-notice__icon {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        background: var(--color-background-tertiary);
        border-radius: var(--radius-md, 0.5rem);
        color: var(--color-text-muted);
      }

      .insights-notice__icon svg {
        width: 16px;
        height: 16px;
      }

      .insights-notice__icon--pattern { color: var(--color-accent-text); }
      .insights-notice__icon--growth { color: var(--color-semantic-success); }
      .insights-notice__icon--concern { color: var(--color-semantic-warning); }
      .insights-notice__icon--celebration { color: var(--color-semantic-success); }
      .insights-notice__icon--memory { color: var(--color-accent-text); }

      .insights-notice__content {
        display: flex;
        flex-direction: column;
        gap: 4px;
        flex: 1;
        min-width: 0;
      }

      .insights-notice__text {
        font-size: var(--text-sm);
        color: var(--color-text-primary);
        line-height: var(--leading-relaxed);
        margin: 0;
      }

      .insights-notice__evidence {
        font-size: var(--text-xs);
        color: var(--color-text-dimmed);
        font-style: italic;
      }

      /* ========================================
         CHAPTER SECTION - Life story awareness
         ======================================== */

      .insights-chapter {
        background: linear-gradient(135deg, 
          var(--persona-tint, var(--color-accent-subtle)) 0%,
          var(--color-background-secondary) 100%
        );
        border-radius: var(--radius-xl, 1.25rem);
        padding: var(--space-4, 16px);
        border: 1px solid var(--color-border-subtle);
      }

      .insights-chapter__header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-2, 8px);
      }

      .insights-chapter__badge {
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-text);
        background: var(--color-background-elevated);
        padding: 2px var(--space-2, 8px);
        border-radius: var(--radius-full);
        text-transform: capitalize;
      }

      .insights-chapter__duration {
        font-size: var(--text-xs);
        color: var(--color-text-dimmed);
      }

      .insights-chapter__title {
        font-family: var(--font-display);
        font-size: var(--text-lg);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-2, 8px) 0;
      }

      .insights-chapter__encouragement {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        font-style: italic;
        margin: 0;
        line-height: var(--leading-relaxed);
      }

      .insights-chapter__arc {
        margin: var(--space-3, 12px) 0 0 0;
        padding-top: var(--space-3, 12px);
        border-top: 1px solid var(--color-border-subtle);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }
`;
}
