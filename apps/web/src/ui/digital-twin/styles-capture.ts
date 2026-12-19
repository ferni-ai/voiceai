/**
 * Digital Twin Auto-Capture, Consent, Loading & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/digital-twin/styles-capture
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { DigitalTwinCssTokens } from './types.js';

function part1(t: DigitalTwinCssTokens): string {
  return `    border: 1px solid var(--color-border-subtle, ${t.cWarm08});
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    margin-bottom: var(--space-4, 16px);
  }

  .digital-twin-capture-card--enabled {
    background: var(--color-accent-subtle, ${t.cAccent08});
    border-color: var(--color-accent, ${t.cAccent});
  }

  .digital-twin-capture-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-2, 8px);
  }

  .digital-twin-capture-title {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
  }

  .digital-twin-capture-title svg {
    width: 18px;
    height: 18px;
    color: var(--color-accent, ${t.cAccent});
  }

  .digital-twin-capture-title h4 {
    font-size: ${t.fs14};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0;
  }

  .digital-twin-capture-description {
    font-size: ${t.fs13};
    color: var(--color-text-secondary, ${t.cTextSecondary});
    line-height: 1.5;
    margin: 0;
  }

  /* Toggle switch */
  .digital-twin-toggle {
    position: relative;
    width: 44px;
    height: 24px;
    flex-shrink: 0;
  }

  .digital-twin-toggle input {
    opacity: 0;
    width: 0;
    height: 0;
  }

  .digital-twin-toggle-track {
    position: absolute;
    cursor: pointer;
    inset: 0;
    background: var(--color-border-subtle, ${t.cWarm20});
    border-radius: var(--radius-full, 9999px);
    transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
  }

  .digital-twin-toggle-track::before {
    content: '';
    position: absolute;
    height: 18px;
    width: 18px;
    left: 3px;
    bottom: 3px;
    background: white;
    border-radius: 50%;
    transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
    box-shadow: ${t.shToggleKnob};
  }

  .digital-twin-toggle input:checked + .digital-twin-toggle-track {
    background: var(--color-accent, ${t.cAccent});
  }

  .digital-twin-toggle input:checked + .digital-twin-toggle-track::before {
    transform: translateX(20px);
  }

  .digital-twin-toggle input:focus-visible + .digital-twin-toggle-track {
    outline: 2px solid var(--color-accent, ${t.cAccent});
    outline-offset: 2px;
  }

  /* Consent card (first-time setup) */
  .digital-twin-consent {
    background: linear-gradient(135deg, var(--color-accent-subtle, ${t.cAccent10}), transparent);
    border: 1px solid var(--color-accent, ${t.cAccent});
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-5, 20px);
    margin-bottom: var(--space-4, 16px);
    text-align: center;
  }

  .digital-twin-consent__icon {
    width: 48px;
    height: 48px;
    margin: 0 auto var(--space-3, 12px);
    background: var(--color-accent, ${t.cAccent});
    border-radius: var(--radius-lg, 12px);`;
}

function part2(t: DigitalTwinCssTokens): string {
  return `    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-on-accent);
  }

  .digital-twin-consent__icon svg {
    width: 24px;
    height: 24px;
  }

  .digital-twin-consent h4 {
    font-size: ${t.fs16};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0 0 var(--space-2, 8px);
  }

  .digital-twin-consent p {
    font-size: ${t.fs14};
    color: var(--color-text-secondary, ${t.cTextSecondary});
    line-height: 1.6;
    margin: 0 0 var(--space-4, 16px);
    max-width: min(320px, 100%);
    margin-left: auto;
    margin-right: auto;
  }

  .digital-twin-consent__btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2, 8px);
    padding: var(--space-3, 12px) var(--space-5, 20px);
    background: var(--color-accent, ${t.cAccent});
    color: var(--color-text-on-accent);
    font-size: ${t.fs14};
    font-weight: 600;
    border: none;
    border-radius: var(--radius-full, 9999px);
    cursor: pointer;
    transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
  }

  .digital-twin-consent__btn:hover {
    transform: translateY(-2px);
    box-shadow: ${t.shConsentHover};
  }

  .digital-twin-consent__btn svg {
    width: 16px;
    height: 16px;
  }

  .digital-twin-consent__skip {
    display: block;
    margin-top: var(--space-3, 12px);
    font-size: ${t.fs13};
    color: var(--color-text-muted, ${t.cTextMuted});
    background: none;
    border: none;
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .digital-twin-consent__skip:hover {
    color: var(--color-text-secondary, ${t.cTextSecondary});
  }

  /* Loading state */
  .digital-twin-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-12, 48px) 0;
    gap: var(--space-3, 12px);
    color: var(--color-text-muted, ${t.cTextMuted});
  }

  .digital-twin-loading__spinner {
    width: 32px;
    height: 32px;
    border: 2px solid var(--color-border-subtle, ${t.cWarm10});
    border-top-color: var(--color-accent, ${t.cAccent});
    border-radius: 50%;
    animation: spin ${t.d08} linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  /* Responsive */
  @media (max-width: 480px) {
    .digital-twin-modal__container {
      width: 100%;
      height: 100%;
      max-height: 100%;
      border-radius: 0;
    }

    .digital-twin-features {
      gap: var(--space-2, 8px);
    }

    .digital-twin-feature {
      padding: var(--space-3, 12px);
    }
  }
`;
}

export function getDigitalTwinCaptureStyles(t: DigitalTwinCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
