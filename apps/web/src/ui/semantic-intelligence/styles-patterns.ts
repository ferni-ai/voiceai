/**
 * Patterns tab styles for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/styles-patterns
 */

export const SEMANTIC_PATTERNS_STYLES = `
  /* ========================================================================
     PATTERNS (Your Patterns Tab)
  ======================================================================== */

  .semantic-patterns-section {
    margin-bottom: var(--space-6, 24px);
  }

  .semantic-patterns-section__title {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    font-size: var(--text-sm);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-secondary);
    margin: 0 0 var(--space-4, 16px);
  }

  .semantic-patterns-section__icon svg {
    width: 16px;
    height: 16px;
    color: var(--color-accent-text);
  }

  .semantic-patterns-cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: var(--space-3, 12px);
  }

  .semantic-pattern-card {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    text-align: center;
  }

  .semantic-pattern-card__visual {
    width: 40px;
    height: 40px;
    margin: 0 auto var(--space-3, 12px);
    background: var(--persona-tint, var(--color-accent-subtle));
    border-radius: var(--radius-full, 9999px);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .semantic-pattern-card__visual svg {
    width: 20px;
    height: 20px;
    color: var(--color-accent-text);
  }

  .semantic-pattern-card__label {
    font-size: var(--text-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
    display: block;
    margin-bottom: var(--space-1, 4px);
  }

  .semantic-pattern-card__value {
    font-size: var(--text-base);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .semantic-emotional-baseline {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    display: flex;
    gap: var(--space-4, 16px);
    flex-wrap: wrap;
  }

  .semantic-emotional-baseline__emotion,
  .semantic-emotional-baseline__stability {
    flex: 1;
    min-width: 120px;
  }

  .semantic-emotional-baseline__label {
    font-size: var(--text-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
    display: block;
    margin-bottom: var(--space-2, 8px);
  }

  .semantic-emotional-baseline__value {
    font-size: var(--text-lg);
    font-weight: 600;
    color: var(--color-text-primary);
    text-transform: capitalize;
  }

  .semantic-emotional-baseline__bar {
    height: 8px;
    background: var(--color-background-tertiary);
    border-radius: var(--radius-full, 9999px);
    overflow: hidden;
    margin-bottom: var(--space-1, 4px);
  }

  .semantic-emotional-baseline__fill {
    height: 100%;
    background: var(--color-accent-primary);
    border-radius: var(--radius-full, 9999px);
    transition: width var(--duration-slow) var(--ease-spring);
  }

  .semantic-emotional-baseline__percent {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-accent-text);
  }

  .semantic-sabotage-patterns {
    margin-top: var(--space-4, 16px);
  }

  .semantic-sabotage-patterns__title {
    font-size: var(--text-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
    margin-bottom: var(--space-3, 12px);
    display: block;
  }

  .semantic-sabotage-pattern {
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
    padding: var(--space-3, 12px);
    background: var(--color-background-secondary);
    border-radius: var(--radius-md, 8px);
    margin-bottom: var(--space-2, 8px);
  }

  .semantic-sabotage-pattern__icon svg {
    width: 16px;
    height: 16px;
    color: var(--color-semantic-warning);
  }

  .semantic-sabotage-pattern__text {
    flex: 1;
    font-size: var(--text-sm);
    color: var(--color-text-primary);
  }

  .semantic-sabotage-pattern__frequency {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-muted);
    background: var(--color-background-tertiary);
    padding: var(--space-1, 4px) var(--space-2, 8px);
    border-radius: var(--radius-sm, 4px);
  }
`;
