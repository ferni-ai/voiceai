/**
 * Insights View Holding, Growth & Milestone Styles
 *
 * Verbatim CSS for the holding, growth, and milestone sections.
 *
 * @module insights-view/styles-holding
 */

function part1(): string {
  return `
      /* ========================================
         HOLDING SECTION - Things I remember
         ======================================== */

      .insights-holding__intro {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-3, 12px) 0;
        font-style: italic;
      }

      .insights-holding__list {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .insights-holding__item {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2, 8px);
        padding: var(--space-2, 8px) var(--space-3, 12px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md, 0.5rem);
        font-size: var(--text-sm);
      }

      .insights-holding__bullet {
        color: var(--color-accent-text);
        font-weight: var(--font-weight-bold, 700);
        flex-shrink: 0;
      }

      .insights-holding__item--dream .insights-holding__bullet {
        color: var(--color-semantic-warning);
      }

      .insights-holding__item--date .insights-holding__bullet {
        color: var(--color-text-dimmed);
      }

      .insights-holding__text {
        flex: 1;
        color: var(--color-text-primary);
      }

      .insights-holding__time {
        font-size: var(--text-xs);
        color: var(--color-text-dimmed);
        flex-shrink: 0;
      }

      .insights-holding__tag {
        font-size: var(--text-2xs, 0.625rem);
        color: var(--color-semantic-warning);
        background: var(--color-semantic-warning-glow);
        padding: 1px 6px;
        border-radius: var(--radius-full);
        flex-shrink: 0;
      }
`;
}

function part2(): string {
  return `
      /* ========================================
         GROWTH SECTION - Gentle progress
         ======================================== */

      .insights-growth {
        display: flex;
        gap: var(--space-3, 12px);
        padding: var(--space-4, 16px);
        background: var(--color-semantic-success-glow);
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-semantic-success);
        border-opacity: 0.2;
      }

      .insights-growth__icon {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--color-semantic-success);
      }

      .insights-growth__icon svg {
        width: 20px;
        height: 20px;
      }

      .insights-growth__content {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .insights-growth__message {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
        margin: 0;
        line-height: var(--leading-relaxed);
      }

      .insights-growth__details {
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
      }

      /* ========================================
         MILESTONE SECTION - Journey together
         ======================================== */

      .insights-milestone {
        text-align: center;
        padding: var(--space-4, 16px);
        background: linear-gradient(135deg, 
          var(--color-background-secondary) 0%,
          var(--persona-tint, var(--color-accent-subtle)) 100%
        );
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle);
      }

      .insights-milestone__badge {
        display: inline-block;
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-accent-text);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.1em);
        margin-bottom: var(--space-2, 8px);
      }

      .insights-milestone__text {
        font-family: var(--font-display);
        font-size: var(--text-base);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-3, 12px) 0;
        line-height: var(--leading-relaxed);
      }

      .insights-milestone__stats {
        display: flex;
        justify-content: center;
        gap: var(--space-2, 8px);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }
`;
}

export function getInsightsHoldingStyles(): string {
  return part1() + part2();
}
