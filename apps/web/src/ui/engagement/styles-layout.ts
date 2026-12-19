/**
 * Modal shell, card, header, and section-header styles for Engagement UI.
 *
 * @module ui/engagement/styles-layout
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EngagementCssTokens } from './types.js';

export function getEngagementLayoutStyles(t: EngagementCssTokens): string {
  return `
      /* ========================================
         ENGAGEMENT PANEL - CENTERED FLOATING MODAL
         Matches Menu/Predictions treatment
         ======================================== */

      .engagement-panel {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-silence, 34px);
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD},
                    visibility ${DURATION.NORMAL}ms ${EASING.STANDARD};
      }

      .engagement-panel--visible {
        opacity: 1;
        visibility: visible;
      }

      /* Backdrop */
      .engagement-panel__backdrop {
        position: absolute;
        inset: 0;
        background: ${t.backdrop};
      }

      /* Card */
      .engagement-panel__card {
        position: relative;
        width: 100%;
        max-width: clamp(294px, 90vw, 420px);
        max-height: 80vh;
        background: ${t.cardBg};
        border-radius: var(--radius-2xl, 1.5rem);
        box-shadow: var(--shadow-2xl);
        border: 1px solid var(--color-border-subtle);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: translateY(20px) scale(0.95);
        opacity: 0;
        transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING},
                    opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
      }

      .engagement-panel--visible .engagement-panel__card {
        transform: translateY(0) scale(1);
        opacity: 1;
      }

      /* Header */
      .engagement-panel__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-5, 20px) var(--space-6, 24px);
        border-bottom: 1px solid var(--color-border-subtle);
        flex-shrink: 0;
      }

      .engagement-panel__title {
        font-family: var(--font-display);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      /* Content */
      .engagement-panel__content {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-5, 20px);
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }

      /* Section Header */
      .engagement-section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--space-3, 12px);
      }

      .engagement-section-label {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.05em);
      }

      .engagement-badge {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-text);
        background: var(--persona-tint, var(--color-accent-subtle));
        padding: var(--space-1, 4px) var(--space-2, 8px);
        border-radius: var(--radius-full, 9999px);
      }

      /* Cards */
      .engagement-card {
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-xl, 1.25rem);
        padding: var(--space-4, 16px);
        animation: engagementCardEnter ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
        opacity: 0;
        transform: translateY(8px);
      }

      @keyframes engagementCardEnter {
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }`;
}
