/**
 * Smart Home Settings Button, Loading, Celebration & Link Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module smart-home-settings/styles-controls
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { SmartHomeCssTokens } from './types.js';

export function getSmartHomeControlStyles(t: SmartHomeCssTokens): string {
  return `
    .smart-home-settings__btn {
      width: 100%;
      padding: 14px 24px;
      border: none;
      border-radius: var(--radius-lg, 12px);
      font-size: ${t.fs3};
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: transform ${DURATION.FAST}ms ${EASING.STANDARD}, background ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .smart-home-settings__btn:hover {
      transform: scale(1.02);
    }

    .smart-home-settings__btn:active {
      transform: scale(0.98);
    }

    .smart-home-settings__btn--primary {
      background: ${t.c12};
      color: white;
    }

    .smart-home-settings__btn--secondary {
      background: ${t.c17};
      color: ${t.c6};
    }

    .smart-home-settings__btn--danger {
      background: ${t.c18};
      color: ${t.c19};
    }

    .smart-home-settings__btn svg {
      width: 18px;
      height: 18px;
    }

    .smart-home-settings__btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none;
    }

    /* Loading state */
    .smart-home-settings__loading {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 48px 24px;
    }

    .smart-home-settings__spinner {
      width: 32px;
      height: 32px;
      border: 3px solid ${t.c16};
      border-top-color: ${t.c12};
      border-radius: 50%;
      animation: smart-home-spin ${t.d1} linear infinite;
    }

    @keyframes smart-home-spin {
      to { transform: rotate(360deg); }
    }

    .smart-home-settings__loading p {
      margin-top: 16px;
      color: ${t.c7};
      font-size: ${t.fs2};
    }

    /* Success celebration */
    .smart-home-settings__success {
      text-align: center;
      padding: 24px;
    }

    .smart-home-settings__success-icon {
      width: 80px;
      height: 80px;
      margin: 0 auto 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c12};
      border-radius: var(--radius-full, 50%);
      color: white;
      animation: smart-home-pop ${t.d2} ${EASING.SPRING};
    }

    @keyframes smart-home-pop {
      0% { transform: scale(0); }
      70% { transform: scale(1.1); }
      100% { transform: scale(1); }
    }

    .smart-home-settings__success-icon svg {
      width: 40px;
      height: 40px;
    }

    .smart-home-settings__success-title {
      font-size: ${t.fs1};
      font-weight: 600;
      color: ${t.c6};
      margin: 0 0 8px;
    }

    .smart-home-settings__success-message {
      font-size: ${t.fs2};
      color: ${t.c9};
      line-height: 1.5;
      margin: 0 0 24px;
    }

    /* External link */
    .smart-home-settings__external-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--color-ferni-on-surface);
      font-size: ${t.fs7};
      text-decoration: none;
      margin-top: 12px;
    }

    .smart-home-settings__external-link:hover {
      text-decoration: underline;
    }
  `;
}
