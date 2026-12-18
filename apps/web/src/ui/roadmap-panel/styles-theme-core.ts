export const ROADMAP_THEME_CORE_STYLES = `
      [data-theme="midnight"] .roadmap-panel__backdrop {
        background: var(--color-background-overlay);
      }

      [data-theme="midnight"] .roadmap-panel__card {
        background: var(--color-background-elevated);
        box-shadow: var(--shadow-2xl);
      }

      [data-theme="midnight"] .roadmap-panel__title {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-panel__eyebrow {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-panel__eyebrow-icon {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-panel__close,
      [data-theme="midnight"] .roadmap-panel__back {
        background: var(--color-background-tertiary);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-panel__close:hover,
      [data-theme="midnight"] .roadmap-panel__back:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-panel__intro {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-panel__section-title {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-panel__section-title::before {
        background: var(--color-accent-primary);
      }

      [data-theme="midnight"] .roadmap-card {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-card:hover {
        border-color: var(--color-accent-primary);
        box-shadow: var(--shadow-lg);
      }

      [data-theme="midnight"] .roadmap-card__icon {
        background: var(--color-accent-subtle);
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-card__headline {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-card__arrival,
      [data-theme="midnight"] .roadmap-card__count,
      [data-theme="midnight"] .roadmap-card__chevron {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-detail__icon {
        background: var(--color-accent-subtle);
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__description {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-detail__timeline {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .roadmap-detail__timeline-value {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__section-title {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-detail__section--existing {
        background: var(--color-accent-subtle);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-detail__list-item {
        color: var(--color-text-secondary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-detail__list-item::before {
        background: var(--color-accent-primary);
      }

      [data-theme="midnight"] .roadmap-detail__check {
        color: var(--color-semantic-success);
      }

      [data-theme="midnight"] .roadmap-panel__seed-balance {
        background: var(--color-accent-subtle);
      }

      [data-theme="midnight"] .roadmap-panel__seed-count {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-panel__seed-info-trigger {
        background: var(--color-background-tertiary);
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-panel__seed-info-trigger:hover {
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
      }

      [data-theme="midnight"] .roadmap-panel__streak-progress {
        background: var(--color-semantic-warning-tint);
      }

      [data-theme="midnight"] .roadmap-panel__streak-count {
        color: var(--color-semantic-warning);
      }

      [data-theme="midnight"] .roadmap-panel__streak-text {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-panel__streak-bar {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .roadmap-panel__streak-next {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-panel__seeds-tooltip {
        background: var(--color-background-elevated);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-panel__seeds-tooltip-arrow {
        border-bottom-color: var(--color-background-elevated);
      }

      [data-theme="midnight"] .roadmap-panel__seeds-tooltip-title {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-panel__seeds-tooltip-list li {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-panel__seeds-tooltip-note {
        color: var(--color-text-muted);
        border-top-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-panel__footer {
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-panel__footer-text {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .stage--seed {
        background: var(--color-background-secondary);
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .stage--sprout {
        background: var(--color-accent-subtle);
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .stage--bud {
        background: var(--color-semantic-warning-glow);
        color: var(--color-semantic-warning);
      }

      [data-theme="midnight"] .stage--bloom {
        background: var(--color-semantic-success-glow);
        color: var(--color-semantic-success);
      }`;
