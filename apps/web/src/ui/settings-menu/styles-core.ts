import { DURATION, EASING } from '../../config/animation-constants.js';

export const SETTINGS_CORE_STYLES = `
      .settings-trigger {
        position: fixed;
        top: var(--ma-rest, 21px);
        right: var(--ma-rest, 21px);
        width: 44px;
        height: 44px;
        z-index: var(--z-fixed);
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-elevated, #fffdfb);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.1));
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-secondary, #5c544a);
        cursor: pointer;
        box-shadow: var(--shadow-md, 0 4px 12px rgba(44, 37, 32, 0.1));
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-trigger:hover {
        background: var(--color-background-secondary, #f5f2ed);
        color: var(--color-text-primary, #2c2520);
        transform: scale(1.05);
      }

      .settings-trigger--active {
        background: var(--color-accent-primary, #2d5a3d);
        color: var(--color-text-on-accent);
        border-color: var(--color-accent-primary, #2d5a3d);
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
        background: var(--color-background-elevated, #fffdfb);
        box-shadow: var(--shadow-2xl, -8px 0 32px rgba(44, 37, 32, 0.15));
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
          var(--color-background-elevated, #fffdfb) 0%,
          var(--color-background-primary, #f5f1e8) 100%
        );
        border-bottom: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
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
          var(--persona-primary, #4a6741) 50%,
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
        font-size: 11px;
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--persona-text, var(--color-accent-text));
      }

      .settings-menu__header h2 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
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
        background: var(--color-background-secondary, #f5f2ed);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.06));
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-muted, #756a5e);
        cursor: pointer;
        transition:
          background ${DURATION.FAST}ms ${EASING.STANDARD},
          color ${DURATION.FAST}ms ${EASING.STANDARD},
          transform ${DURATION.FAST}ms ${EASING.SPRING},
          box-shadow ${DURATION.FAST}ms ${EASING.STANDARD};
        box-shadow: var(--shadow-xs, 0 1px 3px rgba(44, 37, 32, 0.04));
      }

      .settings-menu__close:hover {
        background: var(--color-background-tertiary, #ebe6df);
        color: var(--color-text-primary, #2c2520);
        transform: scale(1.08);
        box-shadow: var(--shadow-sm, 0 2px 8px rgba(44, 37, 32, 0.08));
      }

      .settings-menu__close:active {
        transform: scale(0.92);
        box-shadow: none;
      }

      .settings-menu__close:focus-visible {
        outline: 2px solid var(--persona-primary, #4a6741);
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
        background: var(--color-border-subtle, rgba(44, 37, 32, 0.05));
        opacity: 0;
        transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-menu__section--expanded .settings-menu__section-header::after {
        opacity: 1;
      }

      .settings-menu__section-header:hover {
        background: var(--color-background-secondary, rgba(0, 0, 0, 0.02));
      }

      .settings-menu__section-header:active {
        transform: scale(0.995);
      }

      .settings-menu__section-header:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 2px var(--persona-primary, #4a6741);
      }`;
