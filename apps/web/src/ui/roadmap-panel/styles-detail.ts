export const ROADMAP_DETAIL_STYLES = `
      .roadmap-detail__header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        margin-bottom: var(--space-5, 20px);
      }

      .roadmap-detail__icon {
        width: 56px;
        height: 56px;
        padding: 14px;
        border-radius: var(--radius-xl, 16px);
        flex-shrink: 0;
      }

      .roadmap-detail__icon.stage--seed {
        background: var(--color-background-tertiary);
        color: var(--color-text-muted);
      }

      .roadmap-detail__icon.stage--sprout {
        background: var(--color-accent-subtle);
        color: var(--color-accent-primary);
      }

      .roadmap-detail__icon.stage--bud {
        background: var(--color-semantic-warning-glow);
        color: var(--color-semantic-warning);
      }

      .roadmap-detail__icon.stage--bloom {
        background: var(--color-semantic-success-glow);
        color: var(--color-semantic-success);
      }

      .roadmap-detail__icon svg {
        width: 100%;
        height: 100%;
      }

      .roadmap-detail__stage {
        padding: var(--space-1, 4px) var(--space-3, 12px);
        border-radius: var(--radius-full, 9999px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .roadmap-detail__stage-icon {
        width: 14px;
        height: 14px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .roadmap-detail__stage-icon svg {
        width: 100%;
        height: 100%;
      }

      .roadmap-detail__description {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        color: var(--color-text-secondary);
        line-height: 1.7;
        margin: 0 0 var(--space-5, 20px) 0;
        font-style: italic;
      }

      .roadmap-detail__timeline {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-3, 12px) var(--space-4, 16px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md, 8px);
        margin-bottom: var(--space-5, 20px);
      }

      .roadmap-detail__timeline-label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
      }

      .roadmap-detail__timeline-value {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-accent-primary);
      }

      .roadmap-detail__section {
        margin-bottom: var(--space-5, 20px);
      }

      .roadmap-detail__section--existing {
        padding: var(--space-4, 16px);
        background: var(--color-accent-subtle);
        border-radius: var(--radius-lg, 12px);
        border: 1px solid var(--color-border-subtle);
      }

      .roadmap-detail__section-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-3, 12px) 0;
      }

      .roadmap-detail__list {
        list-style: none;
        padding: 0;
        margin: 0;
      }

      .roadmap-detail__list-item {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        line-height: 1.6;
        padding: var(--space-2, 8px) 0;
        border-bottom: 1px solid var(--color-border-subtle);
        display: flex;
        align-items: flex-start;
        gap: var(--space-2, 8px);
      }

      .roadmap-detail__list-item:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }

      .roadmap-detail__list-item::before {
        content: '';
        width: 6px;
        height: 6px;
        background: var(--color-accent-primary);
        border-radius: 50%;
        flex-shrink: 0;
        margin-top: 7px;
      }

      .roadmap-detail__list--existing .roadmap-detail__list-item::before {
        content: none;
      }

      .roadmap-detail__check {
        width: 18px;
        height: 18px;
        color: var(--color-semantic-success);
        flex-shrink: 0;
      }

      .roadmap-detail__check svg {
        width: 100%;
        height: 100%;
      }`;
