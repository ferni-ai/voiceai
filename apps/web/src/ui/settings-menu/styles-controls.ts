import { DURATION, EASING } from '../../config/animation-constants.js';

export const SETTINGS_CONTROL_STYLES = `
      .settings-menu__badge {
        padding: 3px 10px;
        background: linear-gradient(135deg,
          var(--persona-primary, #4a6741) 0%,
          var(--persona-secondary, #3d5a35) 100%
        );
        color: white;
        font-family: var(--font-body, Inter, sans-serif);
        font-size: 9px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        border-radius: var(--radius-full, 9999px);
        margin-left: auto;
        box-shadow: var(--shadow-sm, 0 2px 4px rgba(74, 103, 65, 0.25));
        animation: badgePulse 2s ease-in-out infinite;
      }

      @keyframes badgePulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.85; }
      }

      .settings-menu__item:hover .settings-menu__badge {
        animation: none;
        transform: scale(1.05);
      }

      .settings-menu__item {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        width: 100%;
        padding: var(--space-3, 12px) var(--space-4, 16px);
        margin-bottom: 2px;
        background: transparent;
        border: none;
        border-radius: var(--radius-lg, 12px);
        cursor: pointer;
        transition:
          background ${DURATION.FAST}ms ${EASING.STANDARD},
          transform ${DURATION.FAST}ms ${EASING.SPRING},
          box-shadow ${DURATION.NORMAL}ms ${EASING.STANDARD};
        text-align: left;
        position: relative;
        min-height: 48px;
      }

      .settings-menu__item::before {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: inherit;
        background: linear-gradient(135deg, var(--persona-tint, rgba(74, 103, 65, 0.06)), transparent);
        opacity: 0;
        transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
        pointer-events: none;
      }

      .settings-menu__item:hover {
        background: var(--color-background-secondary, #f5f2ed);
        transform: translateX(2px);
      }

      .settings-menu__item:hover::before {
        opacity: 1;
      }

      .settings-menu__item:active {
        background: var(--color-background-tertiary, #ebe6df);
        transform: scale(0.98) translateX(0);
      }

      .settings-menu__item:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 2px var(--persona-primary, #4a6741);
      }

      .settings-menu__section--pinned {
        background: linear-gradient(135deg, var(--persona-tint), transparent);
        border-radius: var(--radius-lg);
        margin: 0 var(--space-2) var(--space-2);
        padding: var(--space-2) var(--space-2) !important;
      }

      .settings-menu__section-header--static {
        cursor: default;
        padding: var(--space-2);
      }

      .settings-menu__section-header--static:hover {
        background: transparent;
      }

      .settings-menu__section--pinned .settings-menu__section-chevron {
        display: none;
      }

      .settings-menu__item--pinned {
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        margin-bottom: var(--space-1);
      }

      .settings-menu__item--pinned:hover {
        border-color: var(--persona-text);
      }

      .settings-menu__unpin-btn {
        position: absolute;
        right: var(--space-2);
        top: 50%;
        transform: translateY(-50%);
        width: 20px;
        height: 20px;
        padding: 0;
        background: transparent;
        border: none;
        border-radius: var(--radius-full);
        color: var(--color-text-muted);
        cursor: pointer;
        opacity: 0;
        transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD},
                    color ${DURATION.FAST}ms ${EASING.STANDARD};
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .settings-menu__item--pinned:hover .settings-menu__unpin-btn {
        opacity: 1;
      }

      .settings-menu__unpin-btn:hover {
        color: var(--color-destructive);
      }

      .settings-menu__icon {
        width: 36px;
        height: 36px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--persona-tint, rgba(74, 103, 65, 0.08));
        border-radius: var(--radius-md, 8px);
        color: var(--persona-primary, #4a6741);
        transition:
          background ${DURATION.FAST}ms ${EASING.STANDARD},
          color ${DURATION.FAST}ms ${EASING.STANDARD},
          transform ${DURATION.NORMAL}ms ${EASING.SPRING};
      }

      .settings-menu__icon svg {
        width: 18px;
        height: 18px;
      }

      .settings-menu__item:hover .settings-menu__icon {
        background: var(--persona-primary, #4a6741);
        color: white;
        transform: scale(1.05);
      }

      .settings-menu__item:active .settings-menu__icon {
        transform: scale(0.95);
      }

      .settings-menu__label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: 14px;
        font-weight: 500;
        color: var(--color-text-primary, #2c2520);
        flex: 1;
        letter-spacing: -0.005em;
        transition: color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-menu__item:hover .settings-menu__label {
        color: var(--color-text-primary, #2c2520);
      }

      .settings-menu__item--reach-me {
        background: var(--color-background-secondary, #f5f2ed);
      }

      .settings-menu__text {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .settings-menu__hint {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: 12px;
        line-height: 1.35;
        color: var(--color-text-secondary, #6b5d52);
      }

      .settings-menu__item--active {
        background: var(--color-background-secondary, #f5f2ed);
      }

      .settings-menu__item--active .settings-menu__icon {
        color: var(--color-accent-primary, #2d5a3d);
      }

      .settings-menu__item--active .settings-menu__label::after {
        content: ' ✓';
        color: var(--color-accent-primary, #2d5a3d);
        font-weight: var(--font-weight-semibold, 600);
      }

      .settings-menu__item--toggle {
        justify-content: space-between;
      }

      .settings-menu__toggle-indicator {
        flex-shrink: 0;
        margin-left: auto;
      }

      .settings-menu__toggle-track {
        display: block;
        width: 40px;
        height: 24px;
        background: var(--color-border-subtle, rgba(44, 37, 32, 0.2));
        border-radius: 12px;
        position: relative;
        transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
      }`;
