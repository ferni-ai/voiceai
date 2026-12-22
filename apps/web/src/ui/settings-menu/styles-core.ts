import { DURATION, EASING } from '../../config/animation-constants.js';

export const SETTINGS_CORE_STYLES = `
      .settings-trigger {
        position: fixed;
        top: calc(var(--ma-rest, 21px) + env(safe-area-inset-top, 0px));
        right: calc(var(--ma-rest, 21px) + env(safe-area-inset-right, 0px));
        width: 44px;
        height: 44px;
        z-index: var(--z-fixed);
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-secondary);
        cursor: pointer;
        box-shadow: var(--shadow-md);
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD}, background-color ${DURATION.FAST}ms ${EASING.STANDARD}, color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-trigger:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
        transform: scale(1.05);
      }

      .settings-trigger:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .settings-trigger--active {
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
        border-color: var(--color-accent-primary);
      }

      .settings-trigger svg {
        width: 20px;
        height: 20px;
      }

      .settings-menu {
        position: fixed;
        inset: 0;
        z-index: var(--z-panel);
        pointer-events: none;
        visibility: hidden;
      }

      .settings-menu--visible {
        pointer-events: auto;
        visibility: visible;
      }

      .settings-menu__backdrop {
        position: absolute;
        inset: 0;
        background: var(--backdrop-menu);
        opacity: 0;
        transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
      }

      .settings-menu--visible .settings-menu__backdrop {
        opacity: 1;
      }

      .settings-menu__card {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        width: var(--panel-width, 360px);
        max-width: var(--panel-max-width, 85vw);
        background: var(--color-background-elevated);
        box-shadow: var(--shadow-2xl);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: translateX(100%);
        transition: transform ${DURATION.MODERATE}ms ${EASING.EXPO_OUT};
        padding-top: var(--safe-top, env(safe-area-inset-top, 0px));
      }

      .settings-menu--visible .settings-menu__card {
        transform: translateX(0);
      }

      .settings-menu__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-5, 20px) var(--space-6, 24px);
        background: linear-gradient(180deg,
          var(--color-background-elevated) 0%,
          var(--color-background-primary) 100%
        );
        border-bottom: 1px solid var(--color-border-subtle);
        flex-shrink: 0;
        position: relative;
        overflow: hidden;
      }

      .settings-menu__header::before {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 3px;
        background: linear-gradient(90deg,
          transparent 0%,
          var(--persona-primary) 50%,
          transparent 100%
        );
        opacity: 0.6;
      }

      .settings-menu__header-content {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .settings-menu__header-eyebrow {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs);
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--persona-text, var(--color-accent-text));
      }

      .settings-menu__header h2 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
        letter-spacing: -0.01em;
      }

      .settings-menu__close {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 38px;
        height: 38px;
        padding: 0;
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-muted);
        cursor: pointer;
        transition:
          background ${DURATION.FAST}ms ${EASING.STANDARD},
          color ${DURATION.FAST}ms ${EASING.STANDARD},
          transform ${DURATION.FAST}ms ${EASING.SPRING},
          box-shadow ${DURATION.FAST}ms ${EASING.STANDARD};
        box-shadow: var(--shadow-xs);
      }

      .settings-menu__close:hover {
        background: var(--color-background-tertiary);
        color: var(--color-text-primary);
        transform: scale(1.08);
        box-shadow: var(--shadow-sm);
      }

      .settings-menu__close:active {
        transform: scale(0.92);
        box-shadow: none;
      }

      .settings-menu__close:focus-visible {
        outline: 2px solid var(--persona-primary);
        outline-offset: 2px;
      }

      .settings-menu__close svg {
        width: 16px;
        height: 16px;
        stroke-width: 2;
      }

      .settings-menu__nav {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4, 16px) 0;
      }

      .settings-menu__section {
        padding: 0 var(--space-4, 16px);
        margin-bottom: var(--space-2, 8px);
      }

      .settings-menu__section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        padding: var(--space-3, 12px) var(--space-3, 12px);
        background: transparent;
        border: none;
        border-radius: var(--radius-lg, 12px);
        cursor: pointer;
        transition:
          background ${DURATION.FAST}ms ${EASING.STANDARD},
          transform ${DURATION.FAST}ms ${EASING.SPRING};
        position: relative;
      }

      .settings-menu__section-header::after {
        content: '';
        position: absolute;
        bottom: 0;
        left: var(--space-3, 12px);
        right: var(--space-3, 12px);
        height: 1px;
        background: var(--color-border-subtle);
        opacity: 0;
        transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-menu__section--expanded .settings-menu__section-header::after {
        opacity: 1;
      }

      .settings-menu__section-header:hover {
        background: var(--color-background-secondary);
      }

      .settings-menu__section-header:active {
        transform: scale(0.995);
      }

      .settings-menu__section-header:focus-visible {
        outline: 2px solid var(--persona-primary);
        outline-offset: -2px;
      }`;
