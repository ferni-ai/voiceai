/**
 * Wellbeing Dashboard Calendar, Achievements, Prediction & Loading Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module wellbeing-dashboard/styles-sections
 */

import type { WellbeingCssTokens } from './types.js';

function part1(t: WellbeingCssTokens): string {
  return `  
  .wellbeing-dimension-card__sparkline {
    height: 40px;
    margin: var(--space-2, 8px) 0;
  }
  
  .wellbeing-dimension-card__as-of,
  .wellbeing-quiet {
    font-size: var(--text-xs, 12px);
    color: var(--color-text-muted, ${t.cMuted});
    margin-top: var(--space-2, 8px);
  }

  .wellbeing-quiet__name {
    display: inline-block;
    padding: 2px 8px;
    margin: 2px;
    border-radius: 999px;
    background: var(--color-surface-2, ${t.cBlk04});
  }

  .wellbeing-dimension-card__insight {
    font-size: ${t.f13};
    color: var(--color-text-secondary);
    line-height: 1.4;
  }
  
  /* Mood Calendar */
  .wellbeing-calendar-section {
    margin-bottom: var(--space-8, 32px);
  }
  
  .wellbeing-section-title {
    font-size: ${t.f13};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--color-text-muted);
    margin-bottom: var(--space-3, 12px);
  }
  
  .wellbeing-calendar {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 4px;
  }
  
  .wellbeing-calendar__day-label {
    font-size: ${t.f10};
    text-align: center;
    color: var(--color-text-muted);
    padding: var(--space-1, 4px) 0;
  }
  
  .wellbeing-calendar__cell {
    aspect-ratio: 1;
    border-radius: 4px;
    cursor: pointer;
    transition: transform ${t.dFast} ease;
  }
  
  .wellbeing-calendar__cell:hover {
    transform: scale(1.2);
    z-index: var(--z-docked);
  }
  
  .wellbeing-calendar__cell--empty {
    background: transparent;
    cursor: default;
  }
  
  .wellbeing-calendar__cell--empty:hover {
    transform: none;
  }

  /* Calendar cell score levels - use CSS variables for theming */
  .wellbeing-calendar__cell--high {
    background: var(--color-calendar-high, ${t.cFrn80});
  }
  .wellbeing-calendar__cell--medium {
    background: var(--color-calendar-medium, ${t.cJck80});
  }
  .wellbeing-calendar__cell--low {
    background: var(--color-calendar-low, ${t.cMya60});
  }
  .wellbeing-calendar__cell--very-low {
    background: var(--color-calendar-very-low, ${t.cMya30});
  }
  
  /* Achievements */
  .wellbeing-achievements {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3, 12px);
    margin-bottom: var(--space-8, 32px);
  }
  `;
}

function part2(t: WellbeingCssTokens): string {
  return `  .wellbeing-achievement {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    padding: var(--space-2, 8px) var(--space-3, 12px);
    background: var(--color-background-subtle, ${t.cWarm03});
    border-radius: var(--radius-full, 9999px);
  }
  
  .wellbeing-achievement__icon {
    display: inline-flex;
    width: 16px;
    height: 16px;
    color: var(--persona-text);
  }

  .wellbeing-achievement__icon svg {
    width: 100%;
    height: 100%;
  }
  
  .wellbeing-achievement__title {
    font-size: ${t.f13};
    font-weight: 500;
    color: var(--color-text-primary);
  }
  
  /* Prediction */
  .wellbeing-prediction {
    background: var(--gradient-prediction, linear-gradient(135deg, ${t.cFrn05}, ${t.cPtr05}));
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-5, 20px);
    border: 1px solid var(--persona-tint, ${t.cFrn10});
  }
  
  .wellbeing-prediction__forecast {
    font-size: ${t.f16};
    font-weight: 500;
    color: var(--color-text-primary);
    margin-bottom: var(--space-4, 16px);
  }
  
  .wellbeing-prediction__factors {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4, 16px);
  }
  
  .wellbeing-prediction__factor-group {
    font-size: ${t.f13};
  }
  
  .wellbeing-prediction__factor-title {
    font-weight: 600;
    margin-bottom: var(--space-2, 8px);
  }
  
  .wellbeing-prediction__factor-title--risk {
    color: var(--color-maya-text);
  }
  
  .wellbeing-prediction__factor-title--protective {
    color: var(--color-ferni-text);
  }
  
  .wellbeing-prediction__factor-list {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  
  .wellbeing-prediction__factor-item {
    padding: var(--space-1, 4px) 0;
    color: var(--color-text-secondary);
  }
  
  /* Loading */
  .wellbeing-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-12, 48px);
  }
  
  .wellbeing-spinner {
    width: 40px;
    height: 40px;
    border: 4px solid var(--color-border-subtle, ${t.cWarm10});
    border-top-color: var(--color-ferni-text);
    border-radius: 50%;
    animation: wellbeing-spin ${t.dEnt} linear infinite;
  }
  
  @keyframes wellbeing-spin {
    to { transform: rotate(360deg); }
  }`;
}

export function getWellbeingSectionsStyles(t: WellbeingCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
