/**
 * Vibe Controller Setup Flow, Loading & Ecobee PIN Dialog Styles
 *
 * @module vibe-controller/styles-ecobee
 */

const VIBE_SETUP_AND_DIALOG_STYLES = `
    .vibe-setup {
      padding: var(--spacing-lg);
      background: var(--color-background-secondary);
      border-radius: var(--radius-lg);
      text-align: center;
    }

    .vibe-setup__icon {
      width: 64px;
      height: 64px;
      margin: 0 auto var(--spacing-md);
      background: var(--color-ferni-tint);
      border-radius: var(--radius-full);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--persona-text);
    }

    .vibe-setup__icon svg {
      width: 32px;
      height: 32px;
    }

    .vibe-setup__title {
      font-size: var(--text-lg);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      margin: 0 0 var(--spacing-sm) 0;
    }

    .vibe-setup__desc {
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin: 0 0 var(--spacing-lg) 0;
      line-height: 1.5;
    }

    .vibe-setup__options {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      margin-bottom: var(--spacing-md);
    }

    .vibe-setup__option {
      display: flex;
      align-items: center;
      gap: var(--spacing-md);
      padding: var(--spacing-md);
      background: var(--color-background-elevated);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md);
      cursor: pointer;
      transition: all var(--duration-fast);
    }

    .vibe-setup__option:hover {
      border-color: var(--color-ferni);
      transform: translateY(-1px);
    }

    .vibe-setup__option-icon {
      width: 40px;
      height: 40px;
      background: var(--color-background-secondary);
      border-radius: var(--radius-sm);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-secondary);
    }

    .vibe-setup__option-icon svg {
      width: 20px;
      height: 20px;
    }

    .vibe-setup__option-info {
      flex: 1;
      text-align: left;
    }

    .vibe-setup__option-name {
      font-size: var(--text-base);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-primary);
    }

    .vibe-setup__option-desc {
      font-size: var(--text-sm);
      color: var(--color-text-muted);
    }

    .vibe-setup__option-arrow {
      color: var(--color-text-dimmed);
    }

    .vibe-setup__option-arrow svg {
      width: 16px;
      height: 16px;
    }

    .vibe-setup__skip {
      background: none;
      border: none;
      color: var(--color-text-muted);
      font-size: var(--text-sm);
      cursor: pointer;
      padding: var(--spacing-sm);
    }

    .vibe-setup__skip:hover {
      color: var(--color-text-primary);
    }

    .vibe-connection-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--spacing-xs);
      padding: var(--spacing-xs) var(--space-2_5);
      background: var(--color-semantic-success-tint);
      border-radius: var(--radius-full);
      font-size: var(--text-xs);
      color: var(--color-semantic-success);
    }

    .vibe-connection-badge--warning {
      background: var(--color-semantic-warning-tint);
      color: var(--color-semantic-warning);
    }

    .vibe-connection-badge svg {
      width: 12px;
      height: 12px;
    }

    .vibe-preset--loading,
    .vibe-activity--loading {
      opacity: 0.6;
      pointer-events: none;
    }

    .vibe-preset--loading .vibe-preset__icon,
    .vibe-activity--loading .vibe-activity__icon {
      animation: vibe-pulse var(--duration-dramatic) var(--ease-ease-in-out) infinite;
    }

    @keyframes vibe-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }

    .vibe-control--loading .vibe-control__slider {
      opacity: 0.5;
      pointer-events: none;
    }

    .vibe-music__btn--loading,
    .vibe-not-connected__btn--loading {
      opacity: 0.7;
      pointer-events: none;
    }

    .ecobee-pin-dialog {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: var(--z-modal);
      background: var(--color-utility-backdrop);
    }

    .ecobee-pin-card {
      background: var(--color-background-elevated);
      border-radius: var(--radius-xl);
      padding: var(--spacing-lg);
      max-width: 400px;
      text-align: center;
      box-shadow: var(--shadow-xl);
    }

    .ecobee-pin-card h3 {
      color: var(--color-text-primary);
      margin: 0 0 var(--spacing-md);
      font-size: var(--text-xl);
      font-family: var(--font-display);
    }

    .ecobee-pin-card__instructions {
      color: var(--color-text-secondary);
      margin: 0 0 var(--spacing-md);
    }

    .ecobee-pin-card__pin {
      font-size: var(--text-4xl);
      font-weight: var(--font-weight-bold);
      letter-spacing: 0.5rem;
      color: var(--persona-text);
      padding: var(--spacing-md);
      background: var(--color-background-secondary);
      border-radius: var(--radius-md);
      font-family: var(--font-mono);
      margin: 0 0 var(--spacing-md);
    }

    .ecobee-pin-card__steps {
      text-align: left;
      color: var(--color-text-secondary);
      padding-left: var(--space-5);
      margin: 0 0 var(--spacing-md);
    }

    .ecobee-pin-card__steps li {
      margin: var(--spacing-sm) 0;
    }

    .ecobee-pin-card__expires {
      color: var(--color-text-muted);
      font-size: var(--text-sm);
      margin: 0 0 var(--spacing-md);
    }

    .ecobee-pin-card__cancel {
      background: transparent;
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md);
      padding: var(--space-3) var(--space-5);
      color: var(--color-text-secondary);
      cursor: pointer;
      font-size: var(--text-base);
      transition: all var(--duration-fast);
    }

    .ecobee-pin-card__cancel:hover {
      background: var(--color-background-secondary);
      border-color: var(--color-border-medium);
    }

    .ecobee-pin-card__cancel:focus-visible {
      outline: 2px solid var(--color-ferni);
      outline-offset: 2px;
    }

    @media (prefers-reduced-motion: reduce) {
      .vibe-overlay,
      .vibe-panel,
      .vibe-preset,
      .vibe-music__btn,
      .vibe-temp__btn,
      .vibe-control__slider::-webkit-slider-thumb,
      .ecobee-pin-card__cancel {
        transition: none;
      }

      .vibe-preset--loading .vibe-preset__icon,
      .vibe-activity--loading .vibe-activity__icon {
        animation: none;
      }
    }
`;

export function getVibeSetupAndDialogStyles(): string {
  return VIBE_SETUP_AND_DIALOG_STYLES;
}
