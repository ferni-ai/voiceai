/**
 * Wellbeing Dashboard Dark Theme (Midnight) Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module wellbeing-dashboard/styles-midnight
 */

import type { WellbeingCssTokens } from './types.js';

function part1(t: WellbeingCssTokens): string {
  return `
  /* ========================================================================
     DARK THEME - WCAG AA Compliant
     ======================================================================== */
  [data-theme="midnight"] .wellbeing-modal {
    background: var(--color-background-elevated);
  }

  [data-theme="midnight"] .wellbeing-modal__header {
    border-bottom-color: var(--color-border-subtle, ${t.cWht10});
  }

  [data-theme="midnight"] .wellbeing-modal__eyebrow {
    color: var(--color-accent-secondary);
  }

  [data-theme="midnight"] .wellbeing-modal__title,
  [data-theme="midnight"] .wellbeing-score-ring__number,
  [data-theme="midnight"] .wellbeing-dimension-card__name,
  [data-theme="midnight"] .wellbeing-achievement__title,
  [data-theme="midnight"] .wellbeing-prediction__forecast {
    color: var(--color-text-primary);
  }

  [data-theme="midnight"] .wellbeing-modal__subtitle,
  [data-theme="midnight"] .wellbeing-score-ring__label,
  [data-theme="midnight"] .wellbeing-dimension-card__insight,
  [data-theme="midnight"] .wellbeing-prediction__factor-item {
    color: var(--color-text-secondary);
  }

  [data-theme="midnight"] .wellbeing-section-title,
  [data-theme="midnight"] .wellbeing-calendar__day-label,
  [data-theme="midnight"] .wellbeing-modal__footer-info {
    color: var(--color-text-muted);
  }

  [data-theme="midnight"] .wellbeing-modal__close {
    background: var(--color-background-tertiary);
    color: var(--color-text-secondary);
  }

  [data-theme="midnight"] .wellbeing-modal__close:hover {
    background: var(--color-background-secondary);
    color: var(--color-text-primary);
  }

  [data-theme="midnight"] .wellbeing-dimension-card,
  [data-theme="midnight"] .wellbeing-achievement {
    background: var(--color-background-secondary);
  }

  [data-theme="midnight"] .wellbeing-dimension-card:hover {
    border-color: var(--color-border-subtle, ${t.cWht10});
  }

  [data-theme="midnight"] .wellbeing-score-ring__background {
    stroke: var(--color-border-subtle, ${t.cWht10});
  }

  [data-theme="midnight"] .wellbeing-spinner {
    border-color: var(--color-border-subtle, ${t.cWht10});
    border-top-color: var(--color-accent-secondary);
  }

  /* Dark theme - Magical empty state with deep glows */
  [data-theme="midnight"] .wellbeing-empty {
    color: var(--color-text-secondary);
    background: 
      linear-gradient(
        135deg,
        ${t.cFrn08} 0%,
        ${t.cPtr08} 25%,
        ${t.cMya08} 50%,
        ${t.cNyn08} 75%,
        ${t.cFrn08} 100%
      );
    background-size: 400% 400%;
  }
  
  [data-theme="midnight"] .wellbeing-empty::before {
    background: radial-gradient(circle, var(--color-ferni) 0%, transparent 70%);
    opacity: 0.8;
  }
  
  [data-theme="midnight"] .wellbeing-empty::after {
    background: radial-gradient(circle, var(--color-maya) 0%, transparent 70%);
    opacity: 0.8;
  }
  
  [data-theme="midnight"] .wellbeing-empty__icon {
    filter: ${t.ds4};
  }
  
  [data-theme="midnight"] .wellbeing-empty__title {
    color: var(--color-text-primary);
    background: linear-gradient(
      135deg,
      var(--color-text-primary) 0%,
      var(--color-accent-secondary) 100%
    );
    -webkit-background-clip: text;
    background-clip: text;
  }
  
  [data-theme="midnight"] .wellbeing-empty__dimension {
    background: ${t.cDrk95};
    border-color: ${t.cWht08};
    box-shadow: 
      ${t.s5};
  }
  
  [data-theme="midnight"] .wellbeing-empty__dimension:hover {
    box-shadow: 
      ${t.s6};
  }`;
}

function part2(t: WellbeingCssTokens, btnMidnightCss: string): string {
  return `  
  [data-theme="midnight"] .wellbeing-empty__dimension-icon {
    filter: ${t.ds5};
  }
  
  [data-theme="midnight"] .wellbeing-empty__calendar-preview {
    background: 
      linear-gradient(135deg, ${t.cDrk80}, ${t.cDrk60}),
      linear-gradient(45deg, 
        ${t.cFrn10} 0%, 
        ${t.cMya10} 50%,
        ${t.cNyn10} 100%
      );
    box-shadow: 
      ${t.s7};
  }
  
  [data-theme="midnight"] .wellbeing-empty__calendar-preview::after {
    background: linear-gradient(
      90deg,
      transparent 0%,
      ${t.cWht10} 50%,
      transparent 100%
    );
  }
  
  [data-theme="midnight"] .wellbeing-empty__calendar-cell {
    background: ${t.cWht06};
  }
  
  [data-theme="midnight"] .wellbeing-empty__calendar-cell--highlight {
    --base-opacity: 0.6;
    filter: brightness(1.1);
  }
  
  [data-theme="midnight"] .wellbeing-empty__vision {
    background: linear-gradient(
      135deg,
      ${t.cFrn08} 0%,
      ${t.cMya08} 50%,
      ${t.cNyn08} 100%
    );
    border-color: ${t.cFrn20};
  }
  
  [data-theme="midnight"] .wellbeing-empty__preview-label {
    color: var(--color-accent-secondary);
  }

  [data-theme="midnight"] .wellbeing-modal__footer {
    border-top-color: var(--color-border-subtle, ${t.cWht10});
  }

${btnMidnightCss}

  [data-theme="midnight"] .wellbeing-btn:hover {
    background: var(--color-accent-hover);
  }

  [data-theme="midnight"] .wellbeing-btn--secondary {
    background: transparent;
    color: var(--color-text-primary); /* accent-secondary isn't defined: it fell back to 2.1:1 green */
    border-color: var(--color-border-medium);
  }

  [data-theme="midnight"] .wellbeing-btn--secondary:hover {
    background: var(--persona-tint, ${t.cSge15});
  }

  [data-theme="midnight"] .wellbeing-score-trend--improving {
    color: var(--color-accent-secondary);
  }

  [data-theme="midnight"] .wellbeing-score-trend--declining {
    color: var(--color-semantic-warning);
  }

  [data-theme="midnight"] .wellbeing-dimension-card__trend--up {
    background: var(--persona-tint, ${t.cSge15});
    color: var(--color-accent-secondary);
  }

  [data-theme="midnight"] .wellbeing-dimension-card__trend--down {
    background: var(--color-maya-tint, ${t.cGld15});
    color: var(--color-semantic-warning);
  }

  [data-theme="midnight"] .wellbeing-prediction {
    background: var(--gradient-prediction-dark, linear-gradient(135deg, ${t.cSge08}, ${t.cPtr08}));
    border-color: var(--persona-tint, ${t.cSge20});
  }

  [data-theme="midnight"] .wellbeing-prediction__factor-title--risk {
    color: var(--color-semantic-warning);
  }

  [data-theme="midnight"] .wellbeing-prediction__factor-title--protective {
    color: var(--color-accent-secondary);
  }

  /* Dark theme calendar cells */
  [data-theme="midnight"] .wellbeing-calendar__cell--high {
    background: var(--color-calendar-high-dark, ${t.cSge80});
  }
  [data-theme="midnight"] .wellbeing-calendar__cell--medium {
    background: var(--color-calendar-medium-dark, ${t.cNyn70});
  }
  [data-theme="midnight"] .wellbeing-calendar__cell--low {
    background: var(--color-calendar-low-dark, ${t.cGld50});
  }
  [data-theme="midnight"] .wellbeing-calendar__cell--very-low {
    background: var(--color-calendar-very-low-dark, ${t.cGld25});
  }
`;
}

export function getWellbeingMidnightStyles(t: WellbeingCssTokens, btnMidnightCss: string): string {
  return `${part1(t)}
${part2(t, btnMidnightCss)}`;
}
