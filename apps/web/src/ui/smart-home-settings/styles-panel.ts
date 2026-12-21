/**
 * Smart Home Settings Panel & Card Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module smart-home-settings/styles-panel
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { SmartHomeCssTokens } from './types.js';

function part1(t: SmartHomeCssTokens): string {
  return `
    .smart-home-settings {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      visibility: hidden;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD}, visibility ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .smart-home-settings--visible {
      opacity: 1;
      visibility: visible;
    }

    .smart-home-settings__backdrop {
      position: absolute;
      inset: 0;
      background: ${t.c1};
      backdrop-filter: var(--glass-blur-subtle, blur(8px));
    }

    .smart-home-settings__panel {
      position: relative;
      width: 90%;
      max-width: 480px;
      max-height: 85vh;
      background: ${t.c2};
      border: 1px solid ${t.c3};
      border-radius: var(--radius-xl, 20px);
      box-shadow: var(--shadow-xl, 0 8px 32px ${t.c4});
      display: flex;
      flex-direction: column;
      transform: scale(0.95);
      transition: transform ${DURATION.MODERATE}ms ${EASING.EXPO_OUT};
      overflow: hidden;
    }

    .smart-home-settings--visible .smart-home-settings__panel {
      transform: scale(1);
    }

    .smart-home-settings__header {
      padding: 20px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid ${t.c3};
    }

    .smart-home-settings__title {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .smart-home-settings__title-icon {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c5};
      border-radius: var(--radius-lg, 12px);
      color: var(--color-ferni-on-surface);
    }

    .smart-home-settings__title-icon svg {
      width: 18px;
      height: 18px;
    }

    .smart-home-settings__title h2 {
      margin: 0;
      font-size: ${t.fs1};
      font-weight: 600;
      color: ${t.c6};
    }

    .smart-home-settings__close {
      width: 36px;
      height: 36px;
      border: none;
      background: transparent;
      border-radius: var(--radius-full, 50%);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.c7};
      transition: background ${DURATION.FAST}ms ${EASING.STANDARD}, color ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .smart-home-settings__close:hover {
      background: ${t.c8};
      color: ${t.c6};
    }

    .smart-home-settings__close svg {
      width: 20px;
      height: 20px;
    }

    .smart-home-settings__content {
      padding: 24px;
      overflow-y: auto;
      flex: 1;
    }

    /* Welcome message */
    .smart-home-settings__welcome {
      text-align: center;
      margin-bottom: 24px;
    }

    .smart-home-settings__welcome-text {
      color: ${t.c9};
      font-size: ${t.fs2};
      line-height: 1.5;
      margin: 0;
    }`;
}

function part2(t: SmartHomeCssTokens): string {
  return `
    /* Integration cards */
    .smart-home-settings__integrations {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .smart-home-settings__card {
      background: ${t.c10};
      border: 1px solid ${t.c3};
      border-radius: var(--radius-lg, 12px);
      padding: 16px;
      cursor: pointer;
      transition: transform ${DURATION.FAST}ms ${EASING.STANDARD}, box-shadow ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .smart-home-settings__card:hover {
      transform: translateY(-2px);
      box-shadow: var(--shadow-md, 0 4px 12px ${t.c11});
    }

    .smart-home-settings__card--connected {
      border-color: ${t.c12};
      background: ${t.c13};
    }

    .smart-home-settings__card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .smart-home-settings__card-info {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .smart-home-settings__card-icon {
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c8};
      border-radius: var(--radius-md, 8px);
      color: ${t.c9};
    }

    .smart-home-settings__card--connected .smart-home-settings__card-icon {
      background: ${t.c12};
      color: white;
    }

    .smart-home-settings__card-icon svg {
      width: 22px;
      height: 22px;
    }

    .smart-home-settings__card-text h3 {
      margin: 0 0 4px;
      font-size: ${t.fs3};
      font-weight: 600;
      color: ${t.c6};
    }

    .smart-home-settings__card-text p {
      margin: 0;
      font-size: ${t.fs4};
      color: ${t.c7};
    }

    .smart-home-settings__card-status {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: ${t.fs5};
      font-weight: 500;
    }

    .smart-home-settings__card-status--connected {
      color: var(--color-ferni-on-surface);
    }

    .smart-home-settings__card-status--disconnected {
      color: ${t.c7};
    }

    .smart-home-settings__card-status svg {
      width: 14px;
      height: 14px;
    }

    .smart-home-settings__card-details {
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px solid ${t.c3};
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
    }

    .smart-home-settings__detail {
      font-size: ${t.fs4};
    }

    .smart-home-settings__detail-label {
      color: ${t.c7};
    }

    .smart-home-settings__detail-value {
      color: ${t.c6};
      font-weight: 500;
    }`;
}

export function getSmartHomePanelStyles(t: SmartHomeCssTokens): string {
  return `${part1(t)}\n${part2(t)}`;
}
