import { DURATION, EASING } from '../../config/animation-constants.js';

export const SETTINGS_CORE_STYLES_2 = `
      .settings-menu__section-header h3 {
        font-family: var(--font-display);
        font-size: 13px;
        font-weight: 600;
        color: var(--color-text-primary);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin: 0;
        transition: color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-menu__section--expanded .settings-menu__section-header h3 {
        color: var(--persona-primary, #4a6741);
      }

      .settings-menu__section-chevron {
        width: 18px;
        height: 18px;
        color: var(--color-text-muted);
        background: var(--color-background-tertiary, rgba(0, 0, 0, 0.03));
        border-radius: var(--radius-full, 9999px);
        padding: 3px;
        transition:
          transform ${DURATION.NORMAL}ms ${EASING.SPRING},
          background ${DURATION.FAST}ms ${EASING.STANDARD},
          color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-menu__section-chevron svg {
        width: 100%;
        height: 100%;
      }

      .settings-menu__section--expanded .settings-menu__section-chevron {
        transform: rotate(90deg);
        background: var(--persona-tint, rgba(74, 103, 65, 0.12));
        color: var(--persona-primary, #4a6741);
      }

      .settings-menu__section-header:hover .settings-menu__section-chevron {
        background: var(--color-background-tertiary, rgba(0, 0, 0, 0.05));
      }

      .settings-menu__section-content {
        display: grid;
        grid-template-rows: 0fr;
        transition: grid-template-rows ${DURATION.MODERATE}ms ${EASING.EXPO_OUT};
        overflow: hidden;
      }

      .settings-menu__section--expanded .settings-menu__section-content {
        grid-template-rows: 1fr;
      }

      .settings-menu__section-content > * {
        overflow: hidden;
      }

      .settings-menu__section-content .settings-menu__item {
        opacity: 0;
        transform: translateX(-8px);
        transition:
          opacity ${DURATION.NORMAL}ms ${EASING.EXPO_OUT},
          transform ${DURATION.NORMAL}ms ${EASING.EXPO_OUT},
          background ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item {
        opacity: 1;
        transform: translateX(0);
      }

      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(1) { transition-delay: 30ms; }
      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(2) { transition-delay: 60ms; }
      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(3) { transition-delay: 90ms; }
      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(4) { transition-delay: 120ms; }
      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(5) { transition-delay: 150ms; }
      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(6) { transition-delay: 180ms; }
      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(7) { transition-delay: 210ms; }
      .settings-menu__section--expanded .settings-menu__section-content .settings-menu__item:nth-child(8) { transition-delay: 240ms; }

      .settings-menu__subgroup .settings-menu__item {
        transition-delay: inherit;
      }

      .settings-menu__section--expanded .settings-menu__subgroup:nth-child(1) .settings-menu__item { transition-delay: 30ms; }
      .settings-menu__section--expanded .settings-menu__subgroup:nth-child(2) .settings-menu__item { transition-delay: 80ms; }
      .settings-menu__section--expanded .settings-menu__subgroup:nth-child(3) .settings-menu__item { transition-delay: 130ms; }

      .settings-menu__subgroup {
        margin-bottom: var(--space-3, 12px);
        padding: var(--space-2, 8px) 0;
      }

      .settings-menu__subgroup:last-child {
        margin-bottom: 0;
      }

      .settings-menu__subgroup-header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        padding: var(--space-1, 4px) var(--space-3, 12px) var(--space-2, 8px);
        margin-bottom: var(--space-1, 4px);
      }

      .settings-menu__subgroup-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        color: var(--color-text-muted, #756a5e);
        opacity: 0.5;
      }

      .settings-menu__subgroup-icon svg {
        width: 14px;
        height: 14px;
      }

      .settings-menu__subgroup-label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--color-text-muted, #756a5e);
        opacity: 0.7;
      }

      .settings-menu__subgroup .settings-menu__item {
        padding: var(--space-2, 8px) var(--space-3, 12px);
        min-height: 44px;
      }

      .settings-menu__subgroup .settings-menu__icon {
        width: 32px;
        height: 32px;
      }

      .settings-menu__subgroup .settings-menu__icon svg {
        width: 16px;
        height: 16px;
      }

      .settings-menu__subgroup + .settings-menu__subgroup {
        border-top: 1px solid var(--color-border-subtle, rgba(0, 0, 0, 0.04));
        padding-top: var(--space-3, 12px);
        margin-top: var(--space-2, 8px);
      }

      .settings-menu__quick-actions {
        padding: var(--space-5, 20px) var(--space-4, 16px);
        margin-top: var(--space-3, 12px);
        background: linear-gradient(180deg,
          transparent 0%,
          var(--color-background-secondary, rgba(0, 0, 0, 0.015)) 100%
        );
        border-top: 1px solid var(--color-border-subtle, rgba(0, 0, 0, 0.04));
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .settings-menu__quick-actions .settings-menu__item {
        padding: var(--space-2, 8px) var(--space-3, 12px);
        min-height: 40px;
      }

      .settings-menu__quick-actions .settings-menu__icon {
        width: 28px;
        height: 28px;
        background: transparent;
      }

      .settings-menu__quick-actions .settings-menu__icon svg {
        width: 16px;
        height: 16px;
      }

      .settings-menu__quick-actions .settings-menu__item:hover .settings-menu__icon {
        background: var(--persona-tint, rgba(74, 103, 65, 0.1));
        color: var(--persona-primary, #4a6741);
      }

      .settings-menu__quick-actions .settings-menu__label {
        font-size: 13px;
        color: var(--color-text-secondary);
      }

      .settings-menu__quick-actions .settings-menu__item:hover .settings-menu__label {
        color: var(--color-text-primary);
      }
  `;
