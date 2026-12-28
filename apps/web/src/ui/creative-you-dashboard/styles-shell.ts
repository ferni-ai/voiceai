/**
 * Creative You Dashboard Shell & Picks Grid Styles
 *
 * Verbatim CSS extracted from the original monolith with literal color
 * values supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module creative-you-dashboard/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { CreativeYouCssTokens } from './types.js';

function part1(tokens: CreativeYouCssTokens): string {
  return `
      .creative-dashboard-overlay {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: none;
        align-items: center;
        justify-content: center;
        padding: var(--space-4);
      }

      .creative-dashboard-overlay.open {
        display: flex;
      }

      .creative-dashboard-backdrop {
        position: absolute;
        inset: 0;
        background: ${tokens.backdrop};
      }

      .creative-dashboard-content {
        position: relative;
        width: 100%;
        max-width: clamp(420px, 90vw, 600px);
        max-height: 85vh;
        background: var(--color-background-elevated);
        border-radius: var(--radius-2xl);
        box-shadow: var(--shadow-2xl);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        transform: scale(0.95);
        opacity: 0;
        transition: transform ${DURATION.SLOW}ms ${EASING.SPRING},
                    opacity ${DURATION.NORMAL}ms ease-out;
      }

      .creative-dashboard-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        padding: var(--space-6);
        border-bottom: var(--glass-border-subtle);
      }

      .creative-dashboard-header .eyebrow {
        font-size: var(--text-2xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: var(--tracking-widest);
        text-transform: uppercase;
        color: var(--persona-text);
        margin-bottom: var(--space-1);
        display: block;
      }

      .creative-dashboard-header .welcome-message {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: var(--space-2) 0 0;
        font-weight: var(--font-weight-regular);
      }

      .creative-dashboard-header h2 {
        font-family: var(--font-display);
        font-size: var(--text-3xl);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        margin: 0;
      }

      .creative-dashboard-header .close-btn {
        background: none;
        border: none;
        padding: var(--space-2);
        cursor: pointer;
        color: var(--color-text-muted);
        border-radius: var(--radius-full);
        transition: background ${DURATION.FAST}ms ease;
      }

      .creative-dashboard-header .close-btn:hover,
      .creative-dashboard-header .close-btn:focus-visible {
        background: var(--color-background-glass);
      }

      .creative-dashboard-body {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4) var(--space-6) var(--space-6);
      }`;
}

function part2(): string {
  return `
      .dashboard-section {
        margin-bottom: var(--space-6);
      }

      .dashboard-section h3 {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-3) 0;
      }

      .dashboard-section h3 svg {
        opacity: 0.7;
      }

      /* Daily Picks */
      .picks-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-3);
      }

      @media (max-width: 500px) {
        .picks-grid {
          grid-template-columns: 1fr;
        }
      }

      .pick-card {
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg);
        overflow: hidden;
        cursor: pointer;
        transition: transform ${DURATION.FAST}ms ease,
                    box-shadow ${DURATION.FAST}ms ease;
        border: var(--glass-border-subtle);
      }

      .pick-card:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
      }

      .pick-card[data-loading="true"] {
        min-height: 180px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .pick-loading {
        color: var(--color-text-muted);
        font-size: var(--text-sm);
      }

      .pick-type {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1-5);
        padding: var(--space-1-5) var(--space-3);
        font-size: var(--text-2xs);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-inverse);
        border-radius: 0 0 var(--radius-md) 0;
      }

      .pick-type svg {
        width: 14px;
        height: 14px;
      }

      .pick-thumbnail {
        position: relative;
        height: 100px;
        background-size: cover;
        background-position: center;
        margin: -28px var(--space-3) var(--space-3) var(--space-3);
        border-radius: var(--radius-md);
        overflow: hidden;
      }`;
}

export function getDashboardShellStyles(tokens: CreativeYouCssTokens): string {
  return `${part1(tokens)}
${part2()}`;
}
