/**
 * Commitments and Relationships tab styles for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/styles-commitments-relationships
 */

export const SEMANTIC_COMMITMENTS_RELATIONSHIPS_STYLES = `
  /* ========================================================================
     COMMITMENTS (Remembering Tab)
  ======================================================================== */

  .semantic-commitments-stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
    gap: var(--space-3, 12px);
    margin-bottom: var(--space-5, 20px);
  }

  .semantic-commitment-stat {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    text-align: center;
    border-top: 3px solid var(--stat-color, var(--color-accent-primary));
  }

  .semantic-commitment-stat__icon {
    width: 28px;
    height: 28px;
    margin: 0 auto var(--space-2, 8px);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .semantic-commitment-stat__icon svg {
    width: 20px;
    height: 20px;
    color: var(--stat-color, var(--color-accent-text));
  }

  .semantic-commitment-stat__value {
    font-size: var(--text-2xl);
    font-weight: 700;
    color: var(--color-text-primary);
    display: block;
  }

  .semantic-commitment-stat__label {
    font-size: var(--text-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
  }

  .semantic-commitments-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2, 8px);
  }

  .semantic-commitment-card {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3, 12px);
    background: var(--color-background-secondary);
    border-radius: var(--radius-md, 8px);
    padding: var(--space-3, 12px) var(--space-4, 16px);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-commitment-card__icon {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .semantic-commitment-card__icon svg {
    width: 16px;
    height: 16px;
    color: var(--commitment-color, var(--color-accent-text));
  }

  .semantic-commitment-card__body {
    flex: 1;
  }

  .semantic-commitment-card__content {
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    margin: 0 0 var(--space-1, 4px);
  }

  .semantic-commitment-card__type {
    font-size: var(--text-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--commitment-color, var(--color-text-muted));
  }

  /* ========================================================================
     RELATIONSHIPS (Your People Tab)
  ======================================================================== */

  .semantic-relationships-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: var(--space-3, 12px);
    margin-bottom: var(--space-5, 20px);
  }

  .semantic-relationship-card {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-relationship-card--supporter {
    border-top: 3px solid var(--color-semantic-success);
  }

  .semantic-relationship-card--mentioned {
    border-top: 3px solid var(--color-accent-primary);
  }

  .semantic-relationship-card--drainer {
    border-top: 3px solid var(--color-semantic-warning);
  }

  .semantic-relationship-card__icon {
    width: 32px;
    height: 32px;
    background: var(--color-background-tertiary);
    border-radius: var(--radius-md, 8px);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .semantic-relationship-card__icon svg {
    width: 16px;
    height: 16px;
    color: var(--color-accent-text);
  }

  .semantic-relationship-card__label {
    font-size: var(--text-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
  }

  .semantic-relationship-card__name {
    font-size: var(--text-base);
    font-weight: 600;
    color: var(--color-text-primary);
    display: block;
  }

  .semantic-relationship-card__insight {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .semantic-relationships-note {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3, 12px);
    padding: var(--space-4, 16px);
    background: var(--persona-tint, var(--color-accent-subtle));
    border-radius: var(--radius-lg, 12px);
  }

  .semantic-relationships-note__icon {
    width: 20px;
    height: 20px;
    flex-shrink: 0;
  }

  .semantic-relationships-note__icon svg {
    width: 100%;
    height: 100%;
    color: var(--color-accent-text);
  }

  .semantic-relationships-note__text {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.5;
  }
`;
