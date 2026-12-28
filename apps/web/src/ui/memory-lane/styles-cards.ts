/**
 * Memory cards, emotion tints, anniversary notification, reduced-motion, and
 * responsive styles for Memory Lane UI.
 *
 * @module ui/memory-lane/styles-cards
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { MemoryLaneCssTokens } from './types.js';

function getCardsAndTintsStyles(t: MemoryLaneCssTokens): string {
  return `

    /* Memory Cards */
    .memory-lane-card {
      background: ${t.vBgSubtle02};
      border-radius: var(--radius-lg, 16px);
      padding: var(--space-md, 16px);
      position: relative;
      transition: transform ${DURATION.FAST}ms, opacity ${DURATION.SLOW}ms;
    }

    .memory-lane-card--dismissed {
      opacity: 0;
      transform: translateX(-20px);
    }

    .memory-lane-card__date {
      font-size: var(--font-size-xs, 0.75rem);
      color: ${t.vTextMuted};
      margin-bottom: var(--space-xs, 4px);
    }

    .memory-lane-card__icon {
      position: absolute;
      top: var(--space-md, 16px);
      right: var(--space-md, 16px);
      width: 20px;
      height: 20px;
      color: ${t.vAccent};
      opacity: 0.7;
    }

    .memory-lane-card__icon svg {
      width: 100%;
      height: 100%;
    }

    .memory-lane-card__content {
      font-size: var(--font-size-sm, 0.875rem);
      color: ${t.vTextPrimary};
      line-height: 1.5;
      margin: 0;
      padding-right: var(--space-xl, 48px);
    }

    .memory-lane-card__persona {
      display: block;
      font-size: var(--font-size-xs, 0.75rem);
      color: ${t.vTextMuted};
      margin-top: var(--space-xs, 4px);
    }

    .memory-lane-card__reactions {
      display: flex;
      gap: var(--space-xs, 8px);
      margin-top: var(--space-sm, 12px);
    }

    .memory-lane-card__reaction {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: 1px solid ${t.vBorderSubtle10};
      border-radius: var(--radius-full, 999px);
      color: ${t.vTextMuted};
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .memory-lane-card__reaction:hover {
      background: ${t.vBgHover};
      color: ${t.vTextSecondary};
    }

    .memory-lane-card__reaction--active {
      background: ${t.vAccentSubtle};
      border-color: ${t.vAccent};
      color: ${t.vAccent};
    }

    .memory-lane-card__reaction--dismiss:hover {
      border-color: ${t.vError};
      color: ${t.vError};
    }

    .memory-lane-card__reaction svg {
      width: 16px;
      height: 16px;
    }

    /* Emotion-specific card tints - warm brand colors */
    .memory-lane-card--joyful {
      background: ${t.vJoyful};
    }

    .memory-lane-card--meaningful {
      background: ${t.vMeaningful};
    }

    .memory-lane-card--proud {
      background: ${t.vProud};
    }

    .memory-lane-card--tender {
      background: ${t.vTender};
    }

    .memory-lane-card--funny {
      background: ${t.vFunny};
    }

    .memory-lane-card--hopeful {
      background: ${t.vHopeful};
    }

    .memory-lane-card--growth {
      background: ${t.vGrowth};
    }

    .memory-lane-card--grateful {
      background: ${t.vGrateful};
    }

    .memory-lane-card--milestone {
      background: ${t.vMilestone};
    }

    .memory-lane-card--bittersweet {
      background: ${t.vBittersweet};
    }`;
}

function getNotificationAndMediaStyles(t: MemoryLaneCssTokens): string {
  return `

    /* ========================================
       ANNIVERSARY NOTIFICATION
       Proactive surfacing of "On This Day" memories
       ======================================== */

    .memory-lane-anniversary-notification {
      position: fixed;
      bottom: calc(var(--safe-area-bottom, 0px) + 100px);
      left: 50%;
      transform: translateX(-50%) translateY(20px);
      background: ${t.vBgElevated};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.vShadowXl};
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
      padding: var(--space-md, 16px) var(--space-lg, 20px);
      max-width: min(400px, 90vw);
      cursor: pointer;
      opacity: 0;
      z-index: var(--z-toast);
      transition: opacity ${DURATION.SLOW}ms ${EASING.EXPO_OUT},
                  transform ${DURATION.SLOW}ms ${EASING.SPRING};
    }

    .memory-lane-anniversary-notification.visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    .memory-lane-anniversary-notification:hover {
      transform: translateX(-50%) scale(1.02);
    }

    .memory-lane-anniversary-notification:active {
      transform: translateX(-50%) scale(0.98);
    }

    .anniversary-notification-icon {
      flex-shrink: 0;
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.vAccentSoft};
      border-radius: var(--radius-full, 999px);
      color: ${t.vAccent};
    }

    .anniversary-notification-icon svg {
      width: 20px;
      height: 20px;
    }

    .anniversary-notification-content {
      flex: 1;
      min-width: 0;
    }

    .anniversary-notification-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', system-ui);
      font-size: var(--font-size-sm, 0.875rem);
      font-weight: 600;
      color: ${t.vTextPrimary};
      margin-bottom: 2px;
    }

    .anniversary-notification-preview {
      font-family: var(--font-body, 'Inter', system-ui);
      font-size: var(--font-size-xs, 0.75rem);
      color: ${t.vTextMuted};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-style: italic;
    }

    .anniversary-notification-action {
      flex-shrink: 0;
      font-size: var(--font-size-sm, 0.875rem);
      font-weight: 500;
      color: ${t.vAccent};
    }

    /* Reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .memory-lane-modal,
      .memory-lane-modal__card,
      .memory-lane-card,
      .memory-lane-anniversary-notification {
        transition: opacity ${DURATION.FAST}ms;
      }

      .memory-lane-modal__card {
        transform: none ${t.imp};
      }

      .memory-lane-anniversary-notification {
        transform: translateX(-50%) ${t.imp};
      }
    }

    /* Mobile adjustments */
    @media (max-width: 480px) {
      .memory-lane-modal__card {
        width: 100%;
        max-width: none;
        max-height: 90vh;
        border-radius: var(--radius-xl, 20px) var(--radius-xl, 20px) 0 0;
        margin-top: auto;
      }

      .memory-lane-modal {
        align-items: flex-end;
      }
    }
  `;
}

export function getMemoryLaneCardStyles(t: MemoryLaneCssTokens): string {
  return `${getCardsAndTintsStyles(t)}${getNotificationAndMediaStyles(t)}`;
}
