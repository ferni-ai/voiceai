export const SETTINGS_THEME_STYLES = `
      [data-theme="midnight"] .settings-trigger {
        background: var(--color-background-elevated, #352e28);
        border-color: var(--color-border-subtle, rgba(250, 246, 240, 0.1));
        color: var(--color-text-secondary, #f0ebe4);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
      }

      [data-theme="midnight"] .settings-trigger:hover {
        background: var(--color-background-secondary, #1e1a16);
        color: var(--color-text-primary, #faf6f0);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
      }

      [data-theme="midnight"] .settings-menu__backdrop {
        background: var(--backdrop-menu);
      }

      [data-theme="midnight"] .settings-menu__card {
        background: var(--color-background-elevated, #352e28);
        box-shadow: -8px 0 40px rgba(0, 0, 0, 0.4);
      }

      [data-theme="midnight"] .settings-menu__header {
        background: linear-gradient(180deg,
          var(--color-background-elevated, #352e28) 0%,
          var(--color-background-primary, #1e1a16) 100%
        );
        border-bottom-color: var(--color-border-subtle, rgba(255, 255, 255, 0.06));
      }

      [data-theme="midnight"] .settings-menu__header::before {
        background: linear-gradient(90deg,
          transparent 0%,
          var(--color-accent-secondary, #7cb36b) 50%,
          transparent 100%
        );
      }

      [data-theme="midnight"] .settings-menu__header h2 {
        color: var(--color-text-primary, #faf6f0);
      }

      [data-theme="midnight"] .settings-menu__close {
        background: var(--color-background-tertiary, #2a241f);
        border-color: var(--color-border-subtle, rgba(255, 255, 255, 0.08));
        color: var(--color-text-secondary, #f0ebe4);
      }

      [data-theme="midnight"] .settings-menu__close:hover {
        background: var(--color-background-secondary, #1e1a16);
        color: var(--color-text-primary, #faf6f0);
      }

      [data-theme="midnight"] .settings-menu__item:hover {
        background: var(--color-background-secondary, rgba(255, 255, 255, 0.05));
      }

      [data-theme="midnight"] .settings-menu__item::before {
        background: linear-gradient(135deg, var(--persona-tint, rgba(124, 179, 107, 0.08)), transparent);
      }

      [data-theme="midnight"] .settings-menu__icon {
        background: var(--persona-tint, rgba(124, 179, 107, 0.12));
        color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__item:hover .settings-menu__icon {
        background: var(--color-accent-secondary, #7cb36b);
        color: var(--color-background-primary, #50403a);
      }

      [data-theme="midnight"] .settings-menu__label {
        color: var(--color-text-primary, #faf6f0);
      }

      [data-theme="midnight"] .settings-menu__section-header:hover {
        background: var(--color-background-secondary, rgba(255, 255, 255, 0.03));
      }

      [data-theme="midnight"] .settings-menu__section-header::after {
        background: var(--color-border-subtle, rgba(255, 255, 255, 0.06));
      }

      [data-theme="midnight"] .settings-menu__section-header h3 {
        color: var(--color-text-secondary, #f0ebe4);
      }

      [data-theme="midnight"] .settings-menu__section--expanded .settings-menu__section-header h3 {
        color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__section-chevron {
        background: var(--color-background-tertiary, rgba(255, 255, 255, 0.05));
        color: var(--color-text-muted, #e8e2da);
      }

      [data-theme="midnight"] .settings-menu__section--expanded .settings-menu__section-chevron {
        background: var(--persona-tint, rgba(124, 179, 107, 0.15));
        color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__subgroup-icon,
      [data-theme="midnight"] .settings-menu__subgroup-label {
        color: var(--color-text-muted, #ddd6cc);
      }

      [data-theme="midnight"] .settings-menu__subgroup + .settings-menu__subgroup {
        border-top-color: rgba(255, 255, 255, 0.06);
      }

      [data-theme="midnight"] .settings-menu__badge {
        background: linear-gradient(135deg,
          var(--persona-primary, #5a8a4a) 0%,
          var(--color-accent-secondary, #7cb36b) 100%
        );
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
      }

      [data-theme="midnight"] .settings-menu__quick-actions {
        background: linear-gradient(180deg,
          transparent 0%,
          var(--color-background-secondary, rgba(255, 255, 255, 0.02)) 100%
        );
        border-top-color: var(--color-border-subtle, rgba(255, 255, 255, 0.06));
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__icon {
        background: transparent;
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__item:hover .settings-menu__icon {
        background: var(--persona-tint, rgba(124, 179, 107, 0.12));
        color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__label {
        color: var(--color-text-secondary, #e8e2da);
      }

      [data-theme="midnight"] .settings-menu__quick-actions .settings-menu__item:hover .settings-menu__label {
        color: var(--color-text-primary, #faf6f0);
      }

      [data-theme="midnight"] .settings-menu__section--pinned {
        background: linear-gradient(135deg, var(--persona-tint, rgba(124, 179, 107, 0.08)), transparent);
      }

      [data-theme="midnight"] .settings-menu__item--pinned {
        background: var(--color-background-secondary, rgba(255, 255, 255, 0.03));
        border-color: var(--color-border-subtle, rgba(255, 255, 255, 0.08));
      }

      [data-theme="midnight"] .settings-menu__item--pinned:hover {
        border-color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__unpin-btn {
        color: var(--color-text-muted, #e8e2da);
      }

      [data-theme="midnight"] .settings-menu__item--active {
        background: var(--color-background-secondary, rgba(255, 255, 255, 0.05));
      }

      [data-theme="midnight"] .settings-menu__item--active .settings-menu__label::after {
        color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__toggle-track {
        background: rgba(255, 255, 255, 0.15);
      }

      [data-theme="midnight"] .settings-menu__item--toggle-on .settings-menu__toggle-track {
        background: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__language-current {
        color: var(--color-text-secondary, #e8e2da);
      }

      [data-theme="midnight"] .settings-menu__language-option {
        color: var(--color-text-primary, #faf6f0);
      }

      [data-theme="midnight"] .settings-menu__language-option:hover,
      [data-theme="midnight"] .settings-menu__language-option--active {
        background: var(--color-background-secondary, rgba(255, 255, 255, 0.05));
      }

      [data-theme="midnight"] .settings-menu__language-check {
        color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__item--roadmap {
        background: linear-gradient(135deg, var(--persona-tint, rgba(124, 179, 107, 0.08)), transparent);
        border-color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__item--roadmap:hover {
        background: linear-gradient(135deg, var(--persona-tint, rgba(124, 179, 107, 0.12)), transparent);
      }

      [data-theme="midnight"] .settings-menu__item--roadmap .settings-menu__icon,
      [data-theme="midnight"] .settings-menu__roadmap-hint {
        color: var(--color-accent-secondary, #7cb36b);
      }

      [data-theme="midnight"] .settings-menu__roadmap-badge {
        background: linear-gradient(135deg, var(--persona-primary, #5a8a4a), var(--color-accent-secondary, #7cb36b));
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
        .settings-trigger {
          display: none !important;
        }
      }`;
