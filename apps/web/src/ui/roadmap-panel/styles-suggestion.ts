import { DURATION, EASING } from '../../config/animation-constants.js';

export const ROADMAP_SUGGESTION_STYLES = `
      .roadmap-suggestion__form {
        display: flex;
        flex-direction: column;
        gap: var(--space-5, 20px);
        padding: var(--space-6, 24px);
        flex: 1;
        overflow-y: auto;
      }

      .roadmap-suggestion__intro {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        line-height: 1.6;
        margin: 0;
      }

      .roadmap-suggestion__field {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .roadmap-suggestion__label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .roadmap-suggestion__required {
        color: var(--color-semantic-error);
        margin-left: 2px;
      }

      .roadmap-suggestion__input,
      .roadmap-suggestion__textarea,
      .roadmap-suggestion__select {
        width: 100%;
        padding: var(--space-3, 12px) var(--space-4, 16px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        color: var(--color-text-primary);
        background: var(--color-background-primary);
        border: 1px solid var(--color-border-medium);
        border-radius: var(--radius-md, 8px);
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .roadmap-suggestion__input:focus,
      .roadmap-suggestion__textarea:focus,
      .roadmap-suggestion__select:focus {
        outline: 2px solid var(--color-utility-focus-ring);
        outline-offset: 1px;
        border-color: var(--color-accent-primary);
        box-shadow: var(--shadow-glow);
      }

      .roadmap-suggestion__input::placeholder,
      .roadmap-suggestion__textarea::placeholder {
        color: var(--color-text-muted);
      }

      .roadmap-suggestion__textarea {
        resize: vertical;
        min-height: 120px;
        line-height: 1.5;
      }

      .roadmap-suggestion__select {
        appearance: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23756a5e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: right 12px center;
        padding-right: 40px;
        cursor: pointer;
      }

      .roadmap-suggestion__char-count {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        text-align: right;
      }

      .roadmap-suggestion__char-count--warning {
        color: var(--color-semantic-warning);
      }

      .roadmap-suggestion__char-count--error {
        color: var(--color-semantic-error);
      }

      .roadmap-suggestion__cost-notice {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-4, 16px);
        background: var(--color-accent-glow);
        border-radius: var(--radius-md, 8px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
      }

      .roadmap-suggestion__cost-icon {
        font-size: var(--text-xl);
        line-height: 1;
      }

      .roadmap-suggestion__submit {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-4, 16px) var(--space-6, 24px);
        background: var(--color-accent-primary);
        border: none;
        border-radius: var(--radius-full, 9999px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-on-accent);
        cursor: pointer;
        transition: all ${DURATION.MODERATE}ms ${EASING.SPRING};
        box-shadow: var(--shadow-md);
        margin-top: var(--space-4, 16px);
      }

      .roadmap-suggestion__submit:hover:not(:disabled) {
        background: var(--color-accent-hover);
        transform: translateY(-2px);
        box-shadow: var(--shadow-lg);
      }

      .roadmap-suggestion__submit:active:not(:disabled) {
        transform: translateY(0);
      }

      .roadmap-suggestion__submit:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }

      .roadmap-suggestion__submit-icon {
        font-size: var(--text-lg);
        line-height: 1;
      }

      .roadmap-suggestion__success {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: var(--space-8, 32px);
        flex: 1;
        gap: var(--space-5, 20px);
      }

      .roadmap-suggestion__success-icon {
        width: 80px;
        height: 80px;
        background: var(--color-semantic-success-glow);
        border-radius: var(--radius-full, 9999px);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: var(--text-4xl);
        animation: successPop ${DURATION.SLOW}ms ${EASING.SPRING} forwards;
      }

      @keyframes successPop {
        0% { transform: scale(0); opacity: 0; }
        60% { transform: scale(1.1); }
        100% { transform: scale(1); opacity: 1; }
      }

      .roadmap-suggestion__success-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary);
        margin: 0;
      }

      .roadmap-suggestion__success-text {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        color: var(--color-text-secondary);
        line-height: 1.6;
        margin: 0;
        max-width: min(280px, 100%);
      }

      .roadmap-suggestion__done-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px) var(--space-6, 24px);
        background: var(--color-accent-primary);
        border: none;
        border-radius: var(--radius-full, 9999px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-on-accent);
        cursor: pointer;
        transition: all ${DURATION.MODERATE}ms ${EASING.SPRING};
        margin-top: var(--space-4, 16px);
      }

      .roadmap-suggestion__done-btn:hover {
        background: var(--color-accent-hover);
        transform: translateY(-2px);
      }`;
