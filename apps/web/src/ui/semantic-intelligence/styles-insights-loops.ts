/**
 * Insights and Open Loops tab styles for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/styles-insights-loops
 */

export const SEMANTIC_INSIGHTS_LOOPS_STYLES = `
  /* ========================================================================
     INSIGHT CARDS (Insights Tab)
  ======================================================================== */

  .semantic-insights-feed {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-insight-card {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    border-left: 3px solid var(--color-accent-primary);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-insight-card.priority-critical {
    border-left-color: var(--color-semantic-error);
    background: var(--color-semantic-error-tint);
  }

  .semantic-insight-card.priority-high {
    border-left-color: var(--color-semantic-warning);
  }

  .semantic-insight-card__persona {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    margin-bottom: var(--space-3, 12px);
  }

  .semantic-insight-card__persona-icon {
    width: 24px;
    height: 24px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .semantic-insight-card__persona-icon svg {
    width: 16px;
    height: 16px;
    color: var(--persona-color, var(--color-accent-text));
  }

  .semantic-insight-card__persona-name {
    font-size: var(--text-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--persona-color, var(--color-accent-text));
  }

  .semantic-insight-card__body {
    position: relative;
  }

  .semantic-insight-card__priority {
    position: absolute;
    top: 0;
    right: 0;
  }

  .semantic-insight-card__priority-icon svg {
    width: 16px;
    height: 16px;
    color: var(--color-text-muted);
  }

  .semantic-insight-card__content {
    font-size: var(--text-base);
    color: var(--color-text-primary);
    line-height: 1.6;
    margin: 0 0 var(--space-2, 8px);
    padding-right: var(--space-6, 24px);
  }

  .semantic-insight-card__context {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    font-style: italic;
    margin: 0;
  }

  /* ========================================================================
     LOOPS (Following Up Tab)
  ======================================================================== */

  .semantic-loops-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-loop-card {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-loop-card__header {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    margin-bottom: var(--space-3, 12px);
  }

  .semantic-loop-card__icon {
    width: 28px;
    height: 28px;
    background: var(--persona-tint, var(--color-accent-subtle));
    border-radius: var(--radius-md, 8px);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .semantic-loop-card__icon svg {
    width: 14px;
    height: 14px;
    color: var(--color-accent-text);
  }

  .semantic-loop-card__type {
    font-size: var(--text-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
  }

  .semantic-loop-card__content {
    font-size: var(--text-base);
    color: var(--color-text-primary);
    line-height: 1.5;
    margin: 0 0 var(--space-3, 12px);
  }

  .semantic-loop-card__footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .semantic-loop-card__context {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }

  .semantic-loop-card__date {
    font-size: var(--text-xs);
    color: var(--color-text-dimmed);
  }
`;
