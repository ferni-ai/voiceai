/**
 * Ritual Builder Form & Calendar Step Styles
 *
 * @module ritual-builder/styles-steps
 */

const RITUAL_STEPS_STYLES = `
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
      font-weight: var(--font-weight-medium);
      color: var(--color-text-primary);
      margin-bottom: var(--ma-breath);
    }

    .ritual-builder__row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--ma-pause);
    }

    .ritual-builder__time-options {
      display: flex;
      gap: var(--ma-breath);
    }

    .ritual-builder__time-btn {
      flex: 1;
      padding: var(--ma-breath) var(--ma-pause);
      font-family: var(--font-body);
      font-size: var(--text-xs);
      font-weight: var(--font-weight-medium);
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
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
      border-color: var(--color-accent-text);
    }

    .ritual-builder .ritual-builder__input--error {
      border-color: var(--color-semantic-error);
      animation: inputShake var(--duration-slow) var(--ease-spring);
    }

    @keyframes inputShake {
      0%, 100% { transform: translateX(0); }
      20%, 60% { transform: translateX(-4px); }
      40%, 80% { transform: translateX(4px); }
    }

    .ritual-builder__calendar-toggle {
      margin-bottom: var(--ma-rest);
    }

    .ritual-builder__toggle-container {
      display: flex;
      align-items: center;
      gap: var(--ma-pause);
      cursor: pointer;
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
    }

    .ritual-builder__toggle-slider::before {
      content: '';
      position: absolute;
      top: 3px;
      left: 3px;
      width: 20px;
      height: 20px;
      background: var(--color-background-elevated);
      border-radius: var(--radius-full);
      box-shadow: var(--shadow-sm);
      transition: transform var(--duration-fast) var(--ease-spring);
    }

    .ritual-builder__toggle-container input:checked + .ritual-builder__toggle-slider {
      background: var(--color-accent-primary);
    }

    .ritual-builder__toggle-container input:checked + .ritual-builder__toggle-slider::before {
      transform: translateX(22px);
    }

    .ritual-builder__toggle-label {
      font-family: var(--font-display);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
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
      border-color: var(--color-accent-primary);
    }

    .ritual-builder__suggestion-item--selected {
      background: var(--color-background-secondary);
      border-color: var(--color-accent-primary);
      border-width: 2px;
    }

    .ritual-builder__suggestion-time {
      font-family: var(--font-display);
      font-weight: var(--font-weight-semibold);
      font-size: var(--text-sm);
      color: var(--color-text-primary);
    }

    .ritual-builder__suggestion-day {
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      padding: 2px 6px;
      background: var(--color-background-tertiary);
      border-radius: var(--radius-sm);
    }

    .ritual-builder__suggestion-reason {
      flex: 1 0 100%;
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
      margin-top: 2px;
    }

    .ritual-builder__reminder-options {
      display: flex;
      flex-wrap: wrap;
      gap: var(--ma-breath);
    }

    .ritual-builder__reminder-option {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: var(--ma-breath) var(--ma-pause);
      background: var(--color-background-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md);
      cursor: pointer;
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
      transition:
        background var(--duration-fast) var(--ease-gentle),
        border-color var(--duration-fast) var(--ease-gentle);
    }

    .ritual-builder__reminder-option:has(input:checked) {
      background: var(--color-background-tertiary);
      border-color: var(--color-accent-primary);
      color: var(--color-text-primary);
    }

    .ritual-builder__reminder-option input {
      accent-color: var(--color-accent-primary);
    }
`;

export function getRitualStepsStyles(): string {
  return RITUAL_STEPS_STYLES;
}
