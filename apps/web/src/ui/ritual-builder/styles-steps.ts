/**
 * Ritual Builder Details & Form Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ritual-builder/styles-steps
 */

import type { RitualCssTokens } from './types.js';

function part1(t: RitualCssTokens): string {
  return `
      .ritual-builder__template-meta svg {
        width: 12px;
        height: 12px;
      }

      /* Better Than Human Footer */
      .ritual-builder__bth-footer {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--ma-breath);
        padding: var(--ma-pause) var(--ma-silence);
        background: var(--color-background-secondary);
        border-top: 1px solid var(--color-border-subtle);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .ritual-builder__bth-icon {
        font-size: var(--text-sm);
      }

      .ritual-builder__bth-text {
        font-style: italic;
      }

      /* Form */
      .ritual-builder__form {
        padding: var(--ma-rest) var(--ma-silence);
      }

      .ritual-builder__field {
        margin-bottom: var(--ma-pause);
      }

      .ritual-builder__field label {
        display: block;
        font-family: var(--font-display);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
        margin-bottom: var(--ma-breath);
      }

      .ritual-builder__row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--ma-pause);
      }

      /* Time options */
      .ritual-builder__time-options {
        display: flex;
        gap: var(--ma-breath);
      }

      .ritual-builder__time-btn {
        flex: 1;
        padding: var(--ma-breath) var(--ma-pause);
        font-family: var(--font-body);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-secondary);
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-md);
        cursor: pointer;
        transition: 
          background var(--duration-fast) var(--ease-gentle),
          color var(--duration-fast) var(--ease-gentle),
          border-color var(--duration-fast) var(--ease-gentle);
      }

      .ritual-builder__time-btn:hover {
        background: var(--color-background-tertiary);
        color: var(--color-text-primary);
      }

      .ritual-builder__time-btn--active {
        background: var(--persona-primary, var(--color-accent-primary));
        color: white;
        border-color: var(--color-accent-text);
      }

      /* Input error state */
      .ritual-builder__input--error {
        border-color: var(--color-semantic-error) ${t.imp};
        animation: inputShake var(--duration-slow) var(--ease-spring);
      }

      @keyframes inputShake {
        0%, 100% { transform: translateX(0); }
        20%, 60% { transform: translateX(-4px); }
        40%, 80% { transform: translateX(4px); }
      }

      /* ========================================
         CALENDAR STEP
         ======================================== */

      .ritual-builder__calendar-toggle {
        margin-bottom: var(--ma-rest);
      }

      .ritual-builder__toggle-container {
        display: flex;
        align-items: center;
        gap: var(--ma-pause);
        cursor: pointer;
        user-select: none;
      }

      .ritual-builder__toggle-container input {
        position: absolute;
        opacity: 0;
        width: 0;
        height: 0;
      }

      .ritual-builder__toggle-slider {
        position: relative;
        width: 48px;
        height: 26px;
        background: var(--color-background-tertiary);
        border-radius: var(--radius-full);
        transition: background var(--duration-fast) var(--ease-gentle);
      }`;
}

function part2(): string {
  return `
      .ritual-builder__toggle-slider::before {
        content: '';
        position: absolute;
        top: 3px;
        left: 3px;
        width: 20px;
        height: 20px;
        background: white;
        border-radius: 50%;
        box-shadow: var(--shadow-sm);
        transition: transform var(--duration-fast) var(--ease-spring);
      }

      .ritual-builder__toggle-container input:checked + .ritual-builder__toggle-slider {
        background: var(--persona-primary, var(--color-accent-primary));
      }

      .ritual-builder__toggle-container input:checked + .ritual-builder__toggle-slider::before {
        transform: translateX(22px);
      }

      .ritual-builder__toggle-label {
        font-family: var(--font-display);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .ritual-builder__toggle-hint {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin: var(--ma-breath) 0 0 0;
        padding-left: calc(48px + var(--ma-pause));
      }

      .ritual-builder__calendar-options {
        opacity: 1;
        max-height: 500px;
        overflow: hidden;
        transition: 
          opacity var(--duration-moderate) var(--ease-gentle),
          max-height var(--duration-moderate) var(--ease-gentle);
      }

      .ritual-builder__calendar-options--hidden {
        opacity: 0;
        max-height: 0;
        pointer-events: none;
      }

      .ritual-builder__time-picker {
        display: flex;
        gap: var(--ma-pause);
      }

      .ritual-builder__time-picker input[type="time"] {
        flex: 1;
      }

      .ritual-builder__suggest-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
      }

      .ritual-builder__suggest-btn svg {
        width: 16px;
        height: 16px;
      }

      .ritual-builder__suggestions {
        margin-top: var(--ma-pause);
        padding: var(--ma-pause);
        background: var(--color-background-tertiary);
        border-radius: var(--radius-md);
      }

      .ritual-builder__suggestions--hidden {
        display: none;
      }

      .ritual-builder__loading {
        text-align: center;
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        padding: var(--ma-pause);
      }

      .ritual-builder__suggestion-hint {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin: 0 0 var(--ma-breath) 0;
      }

      .ritual-builder__suggestion-list {
        display: flex;
        flex-direction: column;
        gap: var(--ma-breath);
      }

      .ritual-builder__suggestion-item {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--ma-breath);
        padding: var(--ma-breath) var(--ma-pause);
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-md);
        cursor: pointer;
        text-align: left;
        transition: 
          background var(--duration-fast) var(--ease-gentle),
          border-color var(--duration-fast) var(--ease-gentle);
      }

      .ritual-builder__suggestion-item:hover {
        background: var(--color-background-secondary);
        border-color: var(--persona-primary, var(--color-accent-primary));
      }`;
}

export function getRitualStepsStyles(t: RitualCssTokens): string {
  return `${part1(t)}
${part2()}`;
}
