import type { ActivityCssTokens } from './types.js';

function getActivityShellStyles(t: ActivityCssTokens): string {
  return `
  .activity-panel {
    position: fixed;
    top: 0;
    right: 0;
    width: min(400px, 100vw);
    height: 100vh;
    background: var(--color-bg-primary);
    border-left: 1px solid var(--color-border-subtle);
    transform: translateX(100%);
    transition: transform ${t.durNormal} ${t.easeSpring};
    z-index: var(--z-modal);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .activity-panel--visible {
    transform: translateX(0);
  }

  .activity-panel__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-md);
    border-bottom: 1px solid var(--color-border-subtle);
    flex-shrink: 0;
  }

  .activity-panel__title {
    font-size: ${t.fs1125};
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0;
  }

  .activity-panel__close {
    background: transparent;
    border: none;
    padding: var(--space-xs);
    cursor: pointer;
    color: var(--color-text-secondary);
    border-radius: var(--radius-sm);
    transition: background ${t.durFast} ease;
  }

  .activity-panel__close:hover {
    background: var(--color-bg-secondary);
  }

  .activity-panel__close:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .activity-panel__filters {
    display: flex;
    gap: var(--space-xs);
    padding: var(--space-sm) var(--space-md);
    border-bottom: 1px solid var(--color-border-subtle);
    flex-shrink: 0;
    overflow-x: auto;
  }

  .activity-filter {
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-full);
    font-size: ${t.fs0875};
    color: var(--color-text-secondary);
    cursor: pointer;
    white-space: nowrap;
    transition: all ${t.durFast} ease;
  }

  .activity-filter:hover {
    background: var(--color-bg-tertiary);
  }

  .activity-filter:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .activity-filter--active {
    background: var(--color-accent-primary);
    border-color: var(--color-accent-primary);
    color: var(--color-text-on-accent);
  }

  .activity-panel__content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-md);
  }

  .activity-group {
    margin-bottom: var(--space-lg);
  }

  .activity-group__label {
    font-size: ${t.fs075};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
    margin-bottom: var(--space-sm);
  }

  .activity-card {
    background: var(--color-bg-secondary);
    border-radius: var(--radius-md);
    padding: var(--space-sm) var(--space-md);
    margin-bottom: var(--space-sm);
    border: 1px solid var(--color-border-subtle);
    transition: border-color ${t.durFast} ease;
  }

  .activity-card:hover {
    border-color: var(--color-border-medium);
  }
`;
}

function getActivityCardStyles(t: ActivityCssTokens): string {
  return `
  .activity-card__header {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    margin-bottom: var(--space-xs);
  }

  .activity-card__icon {
    width: 20px;
    height: 20px;
    color: var(--color-text-secondary);
  }

  .activity-card__type {
    font-weight: 500;
    color: var(--color-text-primary);
    flex: 1;
  }

  .activity-card__time {
    font-size: ${t.fs075};
    color: var(--color-text-muted);
  }

  .activity-card__status {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    font-size: ${t.fs0875};
    margin-bottom: var(--space-xs);
  }

  .activity-card__status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .activity-card__status-dot--completed {
    background: var(--color-semantic-success);
  }

  .activity-card__status-dot--in_progress {
    background: var(--color-accent-primary);
    animation: ${t.animPulse};
  }

  .activity-card__status-dot--requested {
    background: var(--color-text-muted);
  }

  .activity-card__status-dot--failed {
    background: var(--color-semantic-error);
  }

  .activity-card__status-dot--cancelled {
    background: var(--color-text-dimmed);
  }

  .activity-card__description {
    font-size: ${t.fs0875};
    color: var(--color-text-secondary);
    line-height: 1.4;
  }

  .activity-card__result {
    font-size: ${t.fs08125};
    color: var(--color-text-muted);
    margin-top: var(--space-xs);
    font-style: italic;
  }

  .activity-empty {
    text-align: center;
    padding: var(--space-xl);
    color: var(--color-text-muted);
  }

  .activity-empty__icon {
    margin-bottom: var(--space-md);
    opacity: 0.5;
  }

  .activity-empty__text {
    font-size: ${t.fs0875};
  }

  .activity-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-xl);
    color: var(--color-text-muted);
  }

  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.5; }
  }

  .activity-offline-banner {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-sm) var(--space-md);
    background: ${t.cWarnSubtle};
    border-bottom: 1px solid ${t.cWarn};
    color: var(--color-text-primary);
    font-size: ${t.fs0875};
  }

  .activity-offline-banner__icon {
    width: 16px;
    height: 16px;
    color: ${t.cWarn};
  }

  @media (prefers-reduced-motion: reduce) {
    .activity-panel {
      transition: none;
    }
    .activity-card__status-dot--in_progress {
      animation: none;
    }
  }
`;
}

export function getActivityStyles(t: ActivityCssTokens): string {
  return getActivityShellStyles(t) + getActivityCardStyles(t);
}
