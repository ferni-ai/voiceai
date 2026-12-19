/**
 * Deep Analysis tab styles for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/styles-deep-analysis
 */

export const SEMANTIC_DEEP_ANALYSIS_STYLES = `
  /* ========================================================================
     DEEP ANALYSIS Tab
  ======================================================================== */

  .semantic-deep-hero__timestamp {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    margin-top: var(--space-2, 8px);
    display: block;
  }

  .semantic-deep-section {
    margin-bottom: var(--space-6, 24px);
  }

  .semantic-deep-section__title {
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

  .semantic-deep-section__icon svg {
    width: 16px;
    height: 16px;
    color: var(--color-accent-text);
  }

  .semantic-deep-insights {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-deep-insight {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-deep-insight__confidence {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    margin-bottom: var(--space-3, 12px);
  }

  .semantic-deep-insight__confidence-bar {
    flex: 1;
    height: 4px;
    background: var(--color-accent-primary);
    border-radius: var(--radius-full, 9999px);
    max-width: 100px;
  }

  .semantic-deep-insight__confidence-label {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-accent-text);
  }

  .semantic-deep-insight__observation {
    font-size: var(--text-base);
    font-weight: 500;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-2, 8px);
  }

  .semantic-deep-insight__significance {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    margin: 0 0 var(--space-2, 8px);
  }

  .semantic-deep-insight__evidence {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2, 8px);
  }

  .semantic-deep-insight__evidence-item {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    background: var(--color-background-tertiary);
    padding: var(--space-1, 4px) var(--space-2, 8px);
    border-radius: var(--radius-sm, 4px);
  }

  .semantic-deep-hypotheses {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-deep-hypothesis {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-deep-hypothesis__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-3, 12px);
  }

  .semantic-deep-hypothesis__probability {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-accent-text);
    background: var(--persona-tint, var(--color-accent-subtle));
    padding: var(--space-1, 4px) var(--space-2, 8px);
    border-radius: var(--radius-sm, 4px);
  }

  .semantic-deep-hypothesis__timeframe {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    text-transform: capitalize;
  }

  .semantic-deep-hypothesis__prediction {
    font-size: var(--text-base);
    font-weight: 500;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-2, 8px);
  }

  .semantic-deep-hypothesis__reasoning {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    margin: 0 0 var(--space-3, 12px);
  }

  .semantic-deep-hypothesis__signals {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2, 8px);
  }

  .semantic-deep-hypothesis__signals-label {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  .semantic-deep-hypothesis__signal {
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
    background: var(--color-background-tertiary);
    padding: var(--space-1, 4px) var(--space-2, 8px);
    border-radius: var(--radius-sm, 4px);
  }

  .semantic-deep-outreach {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }

  .semantic-deep-outreach-card {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    border-left: 3px solid var(--color-accent-primary);
    opacity: 0;
    animation: semanticCardIn var(--duration-slow) var(--ease-spring) forwards;
  }

  .semantic-deep-outreach-card__message {
    font-size: var(--text-base);
    color: var(--color-text-primary);
    margin: 0 0 var(--space-2, 8px);
  }

  .semantic-deep-outreach-card__meta {
    display: flex;
    gap: var(--space-3, 12px);
  }

  .semantic-deep-outreach-card__timing {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-accent-text);
    text-transform: capitalize;
  }

  .semantic-deep-outreach-card__rationale {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  .semantic-deep-guidance {
    background: var(--color-background-secondary);
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
  }

  .semantic-deep-guidance-item {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2, 8px);
    margin-bottom: var(--space-2, 8px);
  }

  .semantic-deep-guidance-item:last-child {
    margin-bottom: 0;
  }

  .semantic-deep-guidance-item__bullet svg {
    width: 14px;
    height: 14px;
    color: var(--color-accent-text);
    flex-shrink: 0;
    margin-top: 2px;
  }

  .semantic-deep-guidance-item__text {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }
`;
