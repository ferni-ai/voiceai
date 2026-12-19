/**
 * Wellbeing Dashboard Empty Calendar, Vision, Footer & Button Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module wellbeing-dashboard/styles-empty-footer
 */

import type { WellbeingCssTokens } from './types.js';

function part1(t: WellbeingCssTokens): string {
  return `  
  .wellbeing-empty__dimension-icon svg {
    width: 100%;
    height: 100%;
    stroke: currentColor;
    stroke-width: 2;
  }
  
  .wellbeing-empty__dimension-name {
    font-size: ${t.f12};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-secondary); /* each dimension's own hue was as low as 2.4:1; the icon keeps it */
    opacity: 0.9;
  }
  
  /* Calendar Preview - Alive with possibility */
  .wellbeing-empty__calendar-preview {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 4px;
    margin-bottom: var(--space-6, 24px);
    padding: var(--space-4, 16px);
    background: 
      linear-gradient(135deg, ${t.cWht90}, ${t.cWht60}),
      linear-gradient(45deg, 
        ${t.cFrn05} 0%, 
        ${t.cMya05} 50%,
        ${t.cNyn05} 100%
      );
    border-radius: var(--radius-xl, 16px);
    box-shadow: 
      ${t.s4};
    animation: wellbeing-fade-in-up ${t.t06} ease-out both;
    animation-delay: ${t.t02};
    /* Shimmer overlay */
    position: relative;
    overflow: hidden;
  }
  
  .wellbeing-empty__calendar-preview::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      90deg,
      transparent 0%,
      ${t.cWht40} 50%,
      transparent 100%
    );
    background-size: 200% 100%;
    animation: wellbeing-shimmer ${t.t3} ease-in-out infinite;
    pointer-events: none;
  }
  
  .wellbeing-empty__calendar-cell {
    aspect-ratio: 1;
    border-radius: var(--radius-md, 8px);
    background: var(--color-border-subtle, ${t.cWarm08});
    --base-opacity: 0.5;
    opacity: var(--base-opacity);
    transition: all ${t.t03} ease;
  }
  
  .wellbeing-empty__calendar-cell--highlight {
    --base-opacity: 0.7;
    animation: wellbeing-calendar-wave ${t.t2} ease-in-out infinite;
    /* Each highlight gets a different color */
  }
  
  .wellbeing-empty__calendar-cell--highlight:nth-child(7n+1) {
    background: var(--color-ferni);
    animation-delay: ${t.t0};
  }
  .wellbeing-empty__calendar-cell--highlight:nth-child(7n+2) {
    background: var(--color-peter);
    animation-delay: ${t.t03};
  }
  .wellbeing-empty__calendar-cell--highlight:nth-child(7n+3) {
    background: var(--color-maya);
    animation-delay: ${t.t06};
  }
  .wellbeing-empty__calendar-cell--highlight:nth-child(7n+4) {
    background: var(--color-alex);
    animation-delay: ${t.t09};
  }
  .wellbeing-empty__calendar-cell--highlight:nth-child(7n+5) {
    background: var(--color-nayan);
    animation-delay: ${t.t12};
  }
  .wellbeing-empty__calendar-cell--highlight:nth-child(7n+6) {
    background: var(--color-jack);
    animation-delay: ${t.t15};
  }
  .wellbeing-empty__calendar-cell--highlight:nth-child(7n) {
    background: var(--color-ferni);
    animation-delay: ${t.t18};
  }
  `;
}

function part2(t: WellbeingCssTokens, btnCss: string): string {
  return `  /* Vision Statement - Inspiring & alive */
  .wellbeing-empty__vision {
    text-align: center;
    font-size: ${t.f15};
    line-height: 1.8;
    color: var(--color-text-secondary);
    padding: var(--space-5, 20px) var(--space-4, 16px);
    margin-bottom: var(--space-4, 16px);
    background: linear-gradient(
      135deg,
      ${t.cFrn04} 0%,
      ${t.cMya04} 50%,
      ${t.cNyn04} 100%
    );
    border-radius: var(--radius-xl, 16px);
    border: 1px solid ${t.cFrn10};
    animation: wellbeing-fade-in-up ${t.t06} ease-out both;
    animation-delay: ${t.t03};
    /* Subtle gradient text effect */
    font-weight: 500;
  }
  
  .wellbeing-empty__vision strong {
    color: var(--color-ferni-text);
    font-weight: 600;
  }
  
  /* CTA Section */
  .wellbeing-empty__cta {
    text-align: center;
    animation: wellbeing-fade-in-up ${t.t06} ease-out both;
    animation-delay: ${t.t04};
  }
  
  /* Reduced motion */
  @media (prefers-reduced-motion: reduce) {
    .wellbeing-empty,
    .wellbeing-empty__dimension,
    .wellbeing-empty__calendar-preview::after,
    .wellbeing-empty__calendar-cell--highlight,
    .wellbeing-empty::before,
    .wellbeing-empty::after,
    .wellbeing-empty__icon {
      animation: none;
    }
    .wellbeing-empty__hero,
    .wellbeing-empty__preview,
    .wellbeing-empty__calendar-preview,
    .wellbeing-empty__vision,
    .wellbeing-empty__cta {
      animation: none;
      opacity: 1;
    }
  }
  
  /* Footer */
  .wellbeing-modal__footer {
    padding: var(--space-4, 16px) var(--space-6, 24px);
    border-top: 1px solid var(--color-border-subtle, ${t.cWarm10});
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-shrink: 0;
  }
  
  .wellbeing-modal__footer-info {
    font-size: ${t.f12};
    color: var(--color-text-muted);
  }
  
${btnCss}
  
  .wellbeing-btn:hover {
    background: var(--color-ferni-dark);
    transform: translateY(-1px);
  }
  
  .wellbeing-btn--secondary {
    background: transparent;
    color: var(--color-ferni-text);
    border: 1px solid var(--color-ferni);
    margin-top: var(--space-4, 16px);
  }
  
  .wellbeing-btn--secondary:hover {
    background: var(--persona-tint, ${t.cFrn10});
    transform: translateY(-1px);
  }
  
  @media (prefers-reduced-motion: reduce) {
    .wellbeing-modal-overlay,
    .wellbeing-modal,
    .wellbeing-dimension-card,
    .wellbeing-calendar__cell,
    .wellbeing-btn,
    .wellbeing-score-ring__progress {
      transition: none;
    }
    .wellbeing-spinner {
      animation: none;
    }
  }`;
}

export function getWellbeingEmptyFooterStyles(t: WellbeingCssTokens, btnCss: string): string {
  return `${part1(t)}
${part2(t, btnCss)}`;
}
