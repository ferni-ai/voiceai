/**
 * Modal shell, header, tabs, loading, empty, and timeline layout styles for Memory Lane UI.
 *
 * @module ui/memory-lane/styles-modal
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { MemoryLaneCssTokens } from './types.js';

function getModalAndHeaderStyles(t: MemoryLaneCssTokens): string {
  return `
    /* ========================================
       MEMORY LANE MODAL
       Centered modal with tabs (brand compliant)
       ======================================== */

    .memory-lane-modal {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: var(--z-modal);
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.EXPO_OUT};
    }

    .memory-lane-modal--open {
      opacity: 1;
      pointer-events: auto;
    }

    .memory-lane-modal__backdrop {
      position: absolute;
      inset: 0;
      ${t.backdropBg}
      backdrop-filter: blur(var(--glass-blur-heavy));
      -webkit-backdrop-filter: blur(var(--glass-blur-heavy));
    }

    .memory-lane-modal__card {
      position: relative;
      background: ${t.vBgElevated};
      border-radius: var(--radius-2xl, 24px);
      box-shadow: ${t.vShadow2xl};
      width: 90%;
      max-width: 520px;
      max-height: 80vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.95);
      transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
    }

    .memory-lane-modal--open .memory-lane-modal__card {
      transform: scale(1);
    }

    /* Header */
    .memory-lane-modal__header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      padding: var(--space-lg, 24px) var(--space-lg, 24px) var(--space-md, 16px);
    }

    .memory-lane-modal__eyebrow {
      display: block;
      font-size: var(--font-size-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: ${t.vAccent};
      margin-bottom: var(--space-xs, 4px);
    }

    .memory-lane-modal__title {
      font-family: var(--font-display, 'Plus Jakarta Sans', system-ui);
      font-size: var(--font-size-xl, 1.5rem);
      font-weight: 600;
      color: ${t.vTextPrimary};
      margin: 0;
    }

    .memory-lane-modal__close {
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: none;
      border-radius: var(--radius-full, 999px);
      color: ${t.vTextSecondary};
      cursor: pointer;
      transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
    }

    .memory-lane-modal__close:hover {
      background: ${t.vBgSubtle05};
      color: ${t.vTextPrimary};
    }

    .memory-lane-modal__close svg {
      width: 20px;
      height: 20px;
    }`;
}

function getTabsAndTimelineStyles(t: MemoryLaneCssTokens): string {
  return `

    /* Tabs */
    .memory-lane-modal__tabs {
      display: flex;
      gap: var(--space-xs, 4px);
      padding: 0 var(--space-lg, 24px);
      border-bottom: 1px solid ${t.vBorderSubtle08};
    }

    .memory-lane-modal__tab {
      padding: var(--space-sm, 12px) var(--space-md, 16px);
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      font-family: var(--font-body, 'Inter', system-ui);
      font-size: var(--font-size-sm, 0.875rem);
      font-weight: 500;
      color: ${t.vTextMuted};
      cursor: pointer;
      transition: color ${DURATION.FAST}ms, border-color ${DURATION.FAST}ms;
    }

    .memory-lane-modal__tab:hover {
      color: ${t.vTextSecondary};
    }

    .memory-lane-modal__tab--active {
      color: ${t.vAccent};
      border-bottom-color: ${t.vAccent};
    }

    /* Content */
    .memory-lane-modal__content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-md, 16px) var(--space-lg, 24px) var(--space-lg, 24px);
    }

    /* Loading */
    .memory-lane-loading {
      padding: var(--space-xl, 48px);
      text-align: center;
      color: ${t.vTextMuted};
      font-style: italic;
    }

    /* Empty state */
    .memory-lane-empty {
      padding: var(--space-xl, 48px) var(--space-lg, 24px);
      text-align: center;
    }

    .memory-lane-empty__text {
      font-size: var(--font-size-md, 1rem);
      color: ${t.vTextSecondary};
      margin: 0 0 var(--space-xs, 8px);
    }

    .memory-lane-empty__subtext {
      font-size: var(--font-size-sm, 0.875rem);
      color: ${t.vTextMuted};
      margin: 0;
    }

    /* Date header (On This Day) */
    .memory-lane-date-header {
      font-family: var(--font-display, 'Plus Jakarta Sans', system-ui);
      font-size: var(--font-size-lg, 1.125rem);
      font-weight: 600;
      color: ${t.vTextPrimary};
      text-align: center;
      padding: var(--space-sm, 12px) 0 var(--space-md, 16px);
    }

    /* Memory list */
    .memory-lane-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 12px);
    }

    /* Timeline */
    .memory-lane-timeline {
      display: flex;
      flex-direction: column;
      gap: var(--space-lg, 24px);
    }

    .memory-lane-timeline__header {
      font-family: var(--font-display, 'Plus Jakarta Sans', system-ui);
      font-size: var(--font-size-sm, 0.875rem);
      font-weight: 600;
      color: ${t.vTextMuted};
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: var(--space-sm, 12px);
    }

    .memory-lane-timeline__group {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 12px);
    }`;
}

export function getMemoryLaneModalStyles(t: MemoryLaneCssTokens): string {
  return `${getModalAndHeaderStyles(t)}${getTabsAndTimelineStyles(t)}`;
}
