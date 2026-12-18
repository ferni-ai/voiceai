/**
 * Teaser/empty state, show-more, responsive, and reduced-motion styles.
 *
 * @module ui/semantic-intelligence/styles-teaser-responsive
 */

export const SEMANTIC_TEASER_RESPONSIVE_STYLES = `
  /* ========================================================================
     TEASER/EMPTY STATE
  ======================================================================== */

  .semantic-teaser {
    position: relative;
    padding: var(--space-4, 16px);
  }

  .semantic-teaser__badge {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1, 4px);
    background: var(--persona-tint, var(--color-accent-subtle));
    color: var(--color-accent-text);
    font-size: var(--text-2xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: var(--space-1, 4px) var(--space-2, 8px);
    border-radius: var(--radius-full, 9999px);
    margin-bottom: var(--space-4, 16px);
  }

  .semantic-teaser__badge-icon svg {
    width: 12px;
    height: 12px;
  }

  .semantic-teaser__header {
    text-align: center;
    margin-bottom: var(--space-5, 20px);
  }

  .semantic-teaser__icon {
    width: 56px;
    height: 56px;
    margin: 0 auto var(--space-4, 16px);
    background: var(--persona-tint, var(--color-accent-subtle));
    border-radius: var(--radius-xl, 16px);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .semantic-teaser__icon svg {
    width: 28px;
    height: 28px;
    color: var(--color-accent-text);
  }

  .semantic-teaser__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: var(--text-xl);
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-2, 8px);
  }

  .semantic-teaser__description {
    font-size: var(--text-base);
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .semantic-teaser__preview {
    position: relative;
    margin-bottom: var(--space-4, 16px);
  }

  .semantic-teaser__item {
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
    padding: var(--space-3, 12px) var(--space-4, 16px);
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    margin-bottom: var(--space-2, 8px);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-teaser__item-icon {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
  }

  .semantic-teaser__item-icon svg {
    width: 100%;
    height: 100%;
    color: var(--color-accent-text);
  }

  .semantic-teaser__item-text {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    font-style: italic;
  }

  .semantic-teaser__fade {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 60px;
    background: linear-gradient(to top, var(--color-background-elevated), transparent);
    pointer-events: none;
  }

  .semantic-teaser__unlock {
    text-align: center;
    padding: var(--space-4, 16px);
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    margin-bottom: var(--space-4, 16px);
  }

  .semantic-teaser__unlock--soon {
    background: var(--persona-tint, var(--color-accent-subtle));
    border: 1px solid var(--color-accent-primary);
  }

  .semantic-teaser__unlock-text {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    margin: 0;
  }

  .semantic-teaser__unlock--soon .semantic-teaser__unlock-text {
    color: var(--color-accent-text);
    font-weight: 500;
  }

  .semantic-teaser__cta {
    text-align: center;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    font-style: italic;
  }

  /* Show More */
  .semantic-show-more {
    text-align: center;
    margin-top: var(--space-4, 16px);
  }

  .semantic-show-more__text {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }

  /* ========================================================================
     RESPONSIVE & ACCESSIBILITY
  ======================================================================== */

  @media (max-width: 480px) {
    .semantic-panel-card {
      max-height: 92vh;
      border-radius: var(--radius-xl, 20px) var(--radius-xl, 20px) 0 0;
      margin-top: auto;
    }

    .semantic-panel-content {
      max-height: calc(92vh - 140px);
    }

    [class*="-hero"] {
      flex-direction: column;
      text-align: center;
    }

    .semantic-relationships-grid,
    .semantic-coaching-profile {
      grid-template-columns: 1fr;
    }

    .semantic-values-card {
      flex-direction: column;
      text-align: center;
    }

    .semantic-values-card__divider {
      transform: rotate(90deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .semantic-panel,
    .semantic-panel-card,
    .semantic-insight-card,
    .semantic-loop-card,
    .semantic-commitment-card,
    .semantic-awareness-card,
    .semantic-values-card,
    .semantic-deep-insight,
    .semantic-deep-hypothesis,
    .semantic-deep-outreach-card,
    .semantic-teaser__item {
      animation: none;
      opacity: 1;
      transition: none;
    }
  }
`;
