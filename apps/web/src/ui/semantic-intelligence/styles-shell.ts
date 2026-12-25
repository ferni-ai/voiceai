/**
 * Panel shell, header, tabs, loading, and shared hero styles.
 *
 * @module ui/semantic-intelligence/styles-shell
 */

export const SEMANTIC_SHELL_STYLES = `
  /* ========================================================================
     SEMANTIC INTELLIGENCE PANEL - "What I've Noticed"
     Rich, story-driven visualization of Ferni's superhuman insights
  ======================================================================== */

  .semantic-panel {
    position: fixed;
    inset: 0;
    background: var(--color-utility-backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: var(--z-modal-backdrop);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--duration-normal) var(--ease-out-expo);
  }

  .semantic-panel.visible {
    opacity: 1;
    pointer-events: auto;
  }

  .semantic-panel-card {
    background: var(--color-background-elevated);
    border-radius: var(--radius-2xl, 24px);
    box-shadow: var(--shadow-2xl);
    width: min(92vw, 680px);
    max-height: 88vh;
    overflow: hidden;
    transform: scale(0.95) translateY(10px);
    opacity: 0;
    transition: all var(--duration-slow) var(--ease-spring);
  }

  .semantic-panel.visible .semantic-panel-card {
    transform: scale(1) translateY(0);
    opacity: 1;
  }

  /* Header */
  .semantic-panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-5, 20px) var(--space-6, 24px);
    border-bottom: 1px solid var(--color-border-subtle);
    background: var(--color-background-elevated);
    position: sticky;
    top: 0;
    z-index: 10;
  }

  .semantic-panel-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: var(--text-xl);
    font-weight: 600;
    color: var(--color-text-primary);
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
  }

  .semantic-panel-title svg {
    width: 24px;
    height: 24px;
    color: var(--color-accent-text);
  }

  .semantic-panel-close {
    width: 36px;
    height: 36px;
    background: var(--color-background-secondary);
    border: none;
    cursor: pointer;
    border-radius: var(--radius-full, 9999px);
    color: var(--color-text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all var(--duration-fast);
  }

  .semantic-panel-close svg {
    width: 18px;
    height: 18px;
  }

  .semantic-panel-close:hover,
  .semantic-panel-close:focus-visible {
    background: var(--color-background-tertiary);
    color: var(--color-text-primary);
  }

  .semantic-panel-close:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  /* Tabs */
  .semantic-panel-tabs {
    display: flex;
    padding: 0 var(--space-4, 16px);
    border-bottom: 1px solid var(--color-border-subtle);
    overflow-x: auto;
    gap: var(--space-1, 4px);
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }

  .semantic-panel-tabs::-webkit-scrollbar {
    display: none;
  }

  .semantic-tab {
    background: none;
    border: none;
    padding: var(--space-3, 12px) var(--space-4, 16px);
    font-family: var(--font-body);
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--color-text-muted);
    cursor: pointer;
    position: relative;
    white-space: nowrap;
    transition: color var(--duration-fast);
  }

  .semantic-tab:hover,
  .semantic-tab:focus-visible {
    color: var(--color-text-primary);
  }

  .semantic-tab:focus-visible {
    outline: none;
    background: var(--color-background-secondary);
    border-radius: var(--radius-md, 8px);
  }

  .semantic-tab.active {
    color: var(--color-accent-text);
    font-weight: 600;
  }

  .semantic-tab.active::after {
    content: '';
    position: absolute;
    bottom: -1px;
    left: var(--space-2, 8px);
    right: var(--space-2, 8px);
    height: 2px;
    background: var(--color-accent-primary);
    border-radius: 1px 1px 0 0;
  }

  /* Content Area */
  .semantic-panel-content {
    padding: var(--space-5, 20px) var(--space-6, 24px);
    overflow-y: auto;
    max-height: calc(88vh - 140px);
  }

  /* Loading State */
  .semantic-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4, 16px);
    padding: var(--space-12, 48px) var(--space-6, 24px);
  }

  .semantic-loading__spinner {
    width: 40px;
    height: 40px;
  }

  .semantic-loading__spinner svg {
    width: 100%;
    height: 100%;
    color: var(--color-accent-text);
  }

  .semantic-loading__text {
    font-size: var(--text-base);
    color: var(--color-text-muted);
    margin: 0;
  }

  /* Hero Sections (per tab) */
  [class*="-hero"] {
    display: flex;
    align-items: flex-start;
    gap: var(--space-4, 16px);
    margin-bottom: var(--space-6, 24px);
    padding-bottom: var(--space-5, 20px);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  [class*="-hero__icon"] {
    width: 48px;
    height: 48px;
    background: var(--persona-tint, var(--color-accent-subtle));
    border-radius: var(--radius-lg, 12px);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  [class*="-hero__icon"] svg {
    width: 24px;
    height: 24px;
    color: var(--color-accent-text);
  }

  [class*="-hero__content"] {
    flex: 1;
  }

  [class*="-hero__title"] {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: var(--text-lg);
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-1, 4px);
  }

  [class*="-hero__subtitle"] {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  @keyframes semanticCardIn {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
`;
