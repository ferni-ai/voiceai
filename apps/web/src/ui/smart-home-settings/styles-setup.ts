/**
 * Smart Home Settings Setup Flow Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module smart-home-settings/styles-setup
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { SmartHomeCssTokens } from './types.js';

export function getSmartHomeSetupStyles(t: SmartHomeCssTokens): string {
  return `
    /* Setup flow */
    .smart-home-settings__setup {
      padding: 24px;
    }

    .smart-home-settings__setup-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 20px;
    }

    .smart-home-settings__back-btn {
      width: 36px;
      height: 36px;
      border: none;
      background: ${t.c8};
      border-radius: var(--radius-full, 50%);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.c9};
      transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .smart-home-settings__back-btn:hover {
      background: ${t.c14};
    }

    .smart-home-settings__back-btn svg {
      width: 18px;
      height: 18px;
    }

    .smart-home-settings__setup-title {
      font-size: ${t.fs6};
      font-weight: 600;
      color: ${t.c6};
      margin: 0;
    }

    .smart-home-settings__step-indicator {
      display: flex;
      gap: 8px;
      margin-bottom: 24px;
    }

    .smart-home-settings__step-dot {
      width: 8px;
      height: 8px;
      border-radius: var(--radius-full, 50%);
      background: ${t.c15};
      transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .smart-home-settings__step-dot--active {
      background: ${t.c12};
    }

    .smart-home-settings__step-dot--complete {
      background: ${t.c12};
    }

    .smart-home-settings__step-content {
      text-align: center;
    }

    .smart-home-settings__step-icon {
      width: 64px;
      height: 64px;
      margin: 0 auto 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c5};
      border-radius: var(--radius-xl, 20px);
      color: var(--color-ferni-on-surface);
    }

    .smart-home-settings__step-icon svg {
      width: 32px;
      height: 32px;
    }

    .smart-home-settings__step-title {
      font-size: ${t.fs6};
      font-weight: 600;
      color: ${t.c6};
      margin: 0 0 8px;
    }

    .smart-home-settings__step-description {
      font-size: ${t.fs2};
      color: ${t.c9};
      line-height: 1.5;
      margin: 0 0 20px;
    }

    .smart-home-settings__input-group {
      margin-bottom: 16px;
      text-align: left;
    }

    .smart-home-settings__input-label {
      display: block;
      font-size: ${t.fs4};
      font-weight: 500;
      color: ${t.c9};
      margin-bottom: 6px;
    }

    .smart-home-settings__input {
      width: 100%;
      padding: 12px 16px;
      border: 1px solid ${t.c16};
      border-radius: var(--radius-md, 8px);
      font-size: ${t.fs3};
      background: ${t.c10};
      color: ${t.c6};
      transition: border-color ${DURATION.FAST}ms ${EASING.STANDARD};
      box-sizing: border-box;
    }

    .smart-home-settings__input:focus {
      outline: none;
      border-color: ${t.c12};
    }

    .smart-home-settings__input::placeholder {
      color: ${t.c7};
    }

    .smart-home-settings__hint {
      font-size: ${t.fs5};
      color: ${t.c7};
      margin-top: 8px;
      line-height: 1.4;
    }`;
}
