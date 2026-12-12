export const SETTINGS_THEME_STYLES = `
      [data-theme="midnight"] .settings-trigger {
        background: var(--color-background-elevated);
        border-color: var(--color-border-subtle);
        color: var(--color-text-secondary);
        box-shadow: var(--shadow-sm);
      }

      [data-theme="midnight"] .settings-trigger:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
        box-shadow: var(--shadow-md);
      }

      [data-theme="midnight"] .settings-menu__backdrop {
        background: var(--backdrop-menu);
      }

      [data-theme="midnight"] .settings-menu__card {
        background: var(--color-background-elevated);
        box-shadow: var(--shadow-2xl);
      }

      [data-theme="midnight"] .settings-menu__header {
        background: linear-gradient(180deg,
          var(--color-background-elevated) 0%,
          var(--color-background-primary) 100%
        );
        border-bottom-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .settings-menu__header::before {
        background: linear-gradient(90deg,
          transparent 0%,
          var(--color-accent-secondary) 50%,
          transparent 100%
        );
      }

      [data-theme="midnight"] .settings-menu__header h2 {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .settings-menu__close {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .settings-menu__close:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .settings-menu__item:hover {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .settings-menu__item::before {
        background: linear-gradient(135deg, var(--persona-tint), transparent);
      }

      [data-theme="midnight"] .settings-menu__icon {
        background: var(--persona-tint);
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__item:hover .settings-menu__icon {
        background: var(--color-accent-secondary);
        color: var(--color-background-primary);
      }

      [data-theme="midnight"] .settings-menu__label {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .settings-menu__section-header:hover {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .settings-menu__section-header::after {
        background: var(--color-border-subtle);
      }

      [data-theme="midnight"] .settings-menu__section-header h3 {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .settings-menu__section--expanded .settings-menu__section-header h3 {
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__section-chevron {
        background: var(--color-background-tertiary);
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .settings-menu__section--expanded .settings-menu__section-chevron {
        background: var(--persona-tint);
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__subgroup-icon,
      [data-theme="midnight"] .settings-menu__subgroup-label {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .settings-menu__subgroup + .settings-menu__subgroup {
        border-top-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .settings-menu__badge {
        background: linear-gradient(135deg,
          var(--persona-primary) 0%,
          var(--color-accent-secondary) 100%
        );
        box-shadow: var(--shadow-sm);
      }

      [data-theme="midnight"] .settings-menu__quick-actions {
        background: linear-gradient(180deg,
          transparent 0%,
          var(--color-background-secondary) 100%
        );
        border-top-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__icon {
        background: transparent;
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__item:hover .settings-menu__icon {
        background: var(--persona-tint);
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__label {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__item:hover .settings-menu__label {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .settings-menu__section--pinned {
        background: linear-gradient(135deg, var(--persona-tint), transparent);
      }

      [data-theme="midnight"] .settings-menu__item--pinned {
        background: var(--color-background-secondary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .settings-menu__item--pinned:hover {
        border-color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__unpin-btn {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .settings-menu__item--active {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .settings-menu__item--active .settings-menu__label::after {
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__toggle-track {
        background: var(--color-border-medium);
      }

      [data-theme="midnight"] .settings-menu__item--toggle-on .settings-menu__toggle-track {
        background: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__language-current {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .settings-menu__language-option {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .settings-menu__language-option:hover,
      [data-theme="midnight"] .settings-menu__language-option--active {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .settings-menu__language-check {
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__item--roadmap {
        background: linear-gradient(135deg, var(--persona-tint), transparent);
        border-color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__item--roadmap:hover {
        background: linear-gradient(135deg, var(--persona-tint), transparent);
      }

      [data-theme="midnight"] .settings-menu__item--roadmap .settings-menu__icon,
      [data-theme="midnight"] .settings-menu__roadmap-hint {
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .settings-menu__roadmap-badge {
        background: linear-gradient(135deg, var(--persona-primary), var(--color-accent-secondary));
      }

      @media (min-width: 769px) and (max-width: 1024px) {
        .settings-menu__card {
          width: min(380px, 100%);
          max-width: 50vw;
        }
      }

      @media (min-width: 481px) and (max-width: 768px) {
        .settings-menu__card {
          width: min(340px, 100%);
          max-width: 65vw;
        }
      }

      @media (max-width: 768px) {
        button.settings-trigger,
        .settings-trigger {
          display: none;
        }
      }`;
