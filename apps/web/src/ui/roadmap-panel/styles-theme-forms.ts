export const ROADMAP_THEME_FORMS_STYLES = `
      [data-theme="midnight"] .roadmap-detail__vote {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-detail__seed-stats {
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-detail__seed-total-count {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__seed-total-label {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-detail__seed-gardeners {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-detail__your-seeds {
        background: var(--color-accent-subtle);
      }

      [data-theme="midnight"] .roadmap-detail__your-seeds-label {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-detail__your-seeds-count {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__seed-btn {
        background: var(--color-background-elevated);
        border-color: var(--color-border-medium);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-detail__seed-btn--add {
        background: var(--color-accent-primary);
        border-color: var(--color-accent-primary);
        color: var(--color-text-on-accent);
      }

      [data-theme="midnight"] .roadmap-detail__seed-btn--add:hover:not(:disabled) {
        background: var(--color-accent-text);
        border-color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__seed-btn--remove:hover:not(:disabled) {
        border-color: var(--color-semantic-error);
        color: var(--color-semantic-error);
      }

      [data-theme="midnight"] .roadmap-detail__vote-hint {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-detail__vote-hint--empty {
        color: var(--color-semantic-warning);
      }

      [data-theme="midnight"] .roadmap-detail__allocator {
        background: var(--color-background-elevated);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-detail__allocator-label {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-detail__slider-btn {
        background: var(--color-background-tertiary);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-detail__slider-btn:hover {
        background: var(--color-accent-subtle);
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__slider {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .roadmap-detail__slider::before {
        background: var(--color-accent-primary);
      }

      [data-theme="midnight"] .roadmap-detail__slider::-webkit-slider-thumb {
        background: var(--color-accent-primary);
      }

      [data-theme="midnight"] .roadmap-detail__slider::-moz-range-thumb {
        background: var(--color-accent-primary);
      }

      [data-theme="midnight"] .roadmap-detail__slider-count {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__slider-label {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-detail__plant-btn {
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
      }

      [data-theme="midnight"] .roadmap-detail__plant-btn:hover:not(:disabled) {
        background: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-detail__remove-btn {
        border-color: var(--color-border-medium);
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-detail__remove-btn:hover:not(:disabled) {
        border-color: var(--color-semantic-error);
        color: var(--color-semantic-error);
        background: var(--color-semantic-error-glow);
      }

      [data-theme="midnight"] .roadmap-panel__suggest-btn {
        background: linear-gradient(135deg,
          var(--color-accent-primary) 0%,
          var(--color-accent-text) 100%);
        color: var(--color-text-on-accent);
      }

      [data-theme="midnight"] .roadmap-panel__suggest-btn:disabled {
        background: var(--color-background-tertiary);
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-panel__recommendations {
        background: linear-gradient(135deg,
          var(--color-accent-subtle) 0%,
          var(--color-accent-subtle) 100%);
        border-color: var(--color-accent-subtle);
      }

      [data-theme="midnight"] .roadmap-panel__recommendations-title {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-panel__recommendations-subtitle {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-recommendation {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .roadmap-recommendation:hover {
        border-color: var(--color-accent-primary);
      }

      [data-theme="midnight"] .roadmap-recommendation__badge {
        background: var(--color-accent-subtle);
      }

      [data-theme="midnight"] .roadmap-recommendation__icon {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-recommendation__headline {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-recommendation__reason {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-recommendation__cta {
        color: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-recommendation__dismiss {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-recommendation__dismiss:hover {
        background: var(--color-semantic-error-glow);
        color: var(--color-semantic-error);
      }

      [data-theme="midnight"] .roadmap-suggestion__intro {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-suggestion__label {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-suggestion__input,
      [data-theme="midnight"] .roadmap-suggestion__textarea,
      [data-theme="midnight"] .roadmap-suggestion__select {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-medium);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-suggestion__input:focus,
      [data-theme="midnight"] .roadmap-suggestion__textarea:focus,
      [data-theme="midnight"] .roadmap-suggestion__select:focus {
        border-color: var(--color-accent-primary);
        box-shadow: var(--shadow-glow);
      }

      [data-theme="midnight"] .roadmap-suggestion__input::placeholder,
      [data-theme="midnight"] .roadmap-suggestion__textarea::placeholder {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-suggestion__select {
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23e8e2da' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");
      }

      [data-theme="midnight"] .roadmap-suggestion__char-count {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .roadmap-suggestion__cost-notice {
        background: var(--color-accent-subtle);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-suggestion__submit {
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
      }

      [data-theme="midnight"] .roadmap-suggestion__submit:hover:not(:disabled) {
        background: var(--color-accent-text);
      }

      [data-theme="midnight"] .roadmap-suggestion__success-icon {
        background: var(--color-accent-subtle);
      }

      [data-theme="midnight"] .roadmap-suggestion__success-title {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .roadmap-suggestion__success-text {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .roadmap-suggestion__done-btn {
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
      }

      [data-theme="midnight"] .roadmap-suggestion__done-btn:hover {
        background: var(--color-accent-text);
      }`;
