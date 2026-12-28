/**
 * Group Coaching Layout & List Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module group-coaching/styles-layout
 */

import { DURATION, EASING, prefersReducedMotion } from '../../config/animation-constants.js';
import type { GroupCoachingCssTokens } from './types.js';

function layoutPart1(t: GroupCoachingCssTokens): string {
  return `
      .group-coaching {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-rest, 21px);
        background: ${t.overlayBg};
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD}, visibility ${DURATION.SLOW}ms;
      }

      .group-coaching--visible {
        opacity: 1;
        visibility: visible;
      }

      .group-coaching__wrapper {
        width: 100%;
        max-width: clamp(336px, 90vw, 480px);
        max-height: 90vh;
        overflow-y: auto;
        background: ${t.elevatedBg};
        border-radius: var(--radius-xl, 1.5rem);
        box-shadow: var(--shadow-2xl);
        transform: ${prefersReducedMotion() ? 'none' : 'scale(0.95)'};
        transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
      }

      .group-coaching--visible .group-coaching__wrapper {
        transform: scale(1);
      }

      .group-coaching__header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .group-coaching__icon {
        width: 24px;
        height: 24px;
        color: ${t.accentPrimary};
      }

      .group-coaching__icon svg { width: 100%; height: 100%; }

      .group-coaching__back {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        background: none;
        border: none;
        font-size: ${t.backFontSize};
        color: var(--color-text-secondary);
        cursor: pointer;
      }

      .group-coaching__title {
        flex: 1;
        font-family: var(--font-display);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .group-coaching__close {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        padding: 0;
        background: var(--color-background-tertiary);
        border: none;
        border-radius: var(--radius-full);
        color: var(--color-text-secondary);
        cursor: pointer;
      }

      .group-coaching__close:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
      }

      .group-coaching__close svg { width: 16px; height: 16px; }

      .group-coaching__content {
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
      }

      .group-coaching__actions {
        display: flex;
        gap: var(--space-2, 8px);
        margin-bottom: var(--ma-rest, 21px);
      }

      .group-coaching__create-btn,
      .group-coaching__join-btn {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        border: none;
        border-radius: var(--radius-lg);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .group-coaching__create-btn {
        background: ${t.accentPrimary};
        color: var(--color-text-on-accent);
      }

      .group-coaching__create-btn:hover {
        background: ${t.accentSecondary};
      }
`;
}

function layoutPart2(t: GroupCoachingCssTokens): string {
  return `
      .group-coaching__join-btn {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
      }

      .group-coaching__join-btn:hover {
        background: var(--color-background-tertiary);
      }

      .group-coaching__create-btn svg,
      .group-coaching__join-btn svg {
        width: 16px;
        height: 16px;
      }

      .group-coaching__sessions h3,
      .group-coaching__participants h3,
      .group-coaching__invite h3 {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin: 0 0 var(--space-3, 12px) 0;
      }

      .group-coaching__session {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
        margin-bottom: var(--space-2, 8px);
      }

      .group-coaching__session-icon {
        width: 1.5rem;
        height: 1.5rem;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-accent-text);
      }

      .group-coaching__session-icon svg {
        width: 100%;
        height: 100%;
      }

      .group-coaching__session-info {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .group-coaching__session-type {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .group-coaching__session-status {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        text-transform: capitalize;
      }

      .group-coaching__session-join {
        padding: var(--space-2, 8px) var(--space-3, 12px);
        font-family: var(--font-body);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium, 500);
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
        border: none;
        border-radius: var(--radius-md);
        cursor: pointer;
      }

      .group-coaching__empty {
        text-align: center;
        padding: var(--ma-rest, 21px);
      }

      .group-coaching__empty p {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0;
      }

      .group-coaching__empty-hint {
        font-size: var(--text-xs) ${t.imp};
        color: var(--color-text-muted) ${t.imp};
        margin-top: var(--space-1, 4px) ${t.imp};
      }

      .group-coaching__types {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .group-coaching__type {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary);
        border: 2px solid transparent;
        border-radius: var(--radius-lg);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
        text-align: left;
      }

      .group-coaching__type:hover {
        background: var(--color-background-tertiary);
        border-color: var(--color-accent-primary);
      }
`;
}

export function getGroupCoachingLayoutStyles(t: GroupCoachingCssTokens): string {
  return layoutPart1(t) + layoutPart2(t);
}
