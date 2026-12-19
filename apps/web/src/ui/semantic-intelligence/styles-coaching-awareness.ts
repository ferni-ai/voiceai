/**
 * Coaching and Self-Awareness tab styles for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/styles-coaching-awareness
 */

export const SEMANTIC_COACHING_AWARENESS_STYLES = `
  /* ========================================================================
     COACHING (Your Growth Tab)
  ======================================================================== */

  .semantic-coaching-profile {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: var(--space-3, 12px);
    margin-bottom: var(--space-5, 20px);
  }

  .semantic-coaching-card {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3, 12px);
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
  }

  .semantic-coaching-card__icon {
    width: 36px;
    height: 36px;
    background: var(--persona-tint, var(--color-accent-subtle));
    border-radius: var(--radius-md, 8px);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .semantic-coaching-card__icon svg {
    width: 18px;
    height: 18px;
    color: var(--color-accent-text);
  }

  .semantic-coaching-card__label {
    font-size: var(--text-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
    display: block;
    margin-bottom: var(--space-1, 4px);
  }

  .semantic-coaching-card__value {
    font-size: var(--text-base);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .semantic-coaching-boundaries {
    background: var(--persona-tint, var(--color-accent-subtle));
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
  }

  .semantic-coaching-boundaries__title {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-secondary);
    margin: 0 0 var(--space-3, 12px);
  }

  .semantic-coaching-boundaries__icon svg {
    width: 16px;
    height: 16px;
    color: var(--color-accent-text);
  }

  .semantic-coaching-boundaries__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2, 8px);
    margin-bottom: var(--space-3, 12px);
  }

  .semantic-coaching-boundary {
    background: var(--color-background-elevated);
    padding: var(--space-2, 8px) var(--space-3, 12px);
    border-radius: var(--radius-full, 9999px);
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .semantic-coaching-boundaries__note {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    margin: 0;
    font-style: italic;
  }

  /* ========================================================================
     AWARENESS (Your Journey Tab)
  ======================================================================== */

  .semantic-awareness-section {
    margin-bottom: var(--space-6, 24px);
  }

  .semantic-awareness-section__title {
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

  .semantic-awareness-section__icon svg {
    width: 16px;
    height: 16px;
    color: var(--color-accent-text);
  }

  .semantic-awareness-cards {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-awareness-card {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-awareness-card__area {
    font-size: var(--text-base);
    font-weight: 500;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-2, 8px);
  }

  .semantic-awareness-card__evidence {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    margin: 0;
    font-style: italic;
  }

  .semantic-values-cards {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-values-card {
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-values-card__value,
  .semantic-values-card__behavior {
    flex: 1;
  }

  .semantic-values-card__label {
    font-size: var(--text-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
    display: block;
    margin-bottom: var(--space-1, 4px);
  }

  .semantic-values-card__text {
    font-size: var(--text-sm);
    color: var(--color-text-primary);
  }

  .semantic-values-card__divider {
    flex-shrink: 0;
  }

  .semantic-values-card__arrow svg {
    width: 16px;
    height: 16px;
    color: var(--color-text-muted);
  }

  .semantic-awareness-note {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    font-style: italic;
    margin: var(--space-4, 16px) 0 0;
    text-align: center;
  }
`;
