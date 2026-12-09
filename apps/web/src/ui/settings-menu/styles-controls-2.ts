import { DURATION, EASING } from '../../config/animation-constants.js';

export const SETTINGS_CONTROL_STYLES_2 = `
      .settings-menu__toggle-thumb {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 20px;
        height: 20px;
        background: white;
        border-radius: 50%;
        box-shadow: var(--shadow-xs, 0 1px 3px rgba(0, 0, 0, 0.2));
        transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
      }

      .settings-menu__item--toggle-on .settings-menu__toggle-track {
        background: var(--color-accent-primary, #2d5a3d);
      }

      .settings-menu__item--toggle-on .settings-menu__toggle-thumb {
        transform: translateX(16px);
      }

      .settings-menu__language-selector {
        position: relative;
      }

      .settings-menu__item--expandable {
        justify-content: flex-start;
      }

      .settings-menu__language-current {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-left: auto;
        color: var(--color-text-secondary);
        font-size: var(--text-sm);
      }

      .settings-menu__language-tag {
        font-size: 0.6875rem;
        font-weight: 600;
        letter-spacing: 0.06em;
        color: var(--color-text-secondary);
      }

      .settings-menu__language-name {
        font-family: var(--font-body);
      }

      .settings-menu__chevron {
        width: 16px;
        height: 16px;
        color: var(--color-text-muted);
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD};
        flex-shrink: 0;
      }

      .settings-menu__chevron svg {
        width: 100%;
        height: 100%;
      }

      .settings-menu__item--expanded .settings-menu__chevron {
        transform: rotate(90deg);
      }

      .settings-menu__language-list-inner {
        overflow: hidden;
        padding-left: var(--space-4, 16px);
        padding-top: var(--space-2, 8px);
        animation: slideDown ${DURATION.NORMAL}ms ${EASING.STANDARD};
        display: block;
      }

      @keyframes slideDown {
        from {
          opacity: 0;
          transform: translateY(-8px);
          max-height: 0;
        }
        to {
          opacity: 1;
          transform: translateY(0);
          max-height: 500px;
        }
      }

      .settings-menu__language-option {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        width: 100%;
        padding: var(--space-2, 8px) var(--space-4, 16px);
        margin-bottom: 2px;
        background: transparent;
        border: none;
        border-radius: var(--radius-md, 0.5rem);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
        text-align: left;
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
      }

      .settings-menu__language-option:hover,
      .settings-menu__language-option--active {
        background: var(--color-background-secondary, #f5f2ed);
      }

      .settings-menu__language-option--active .settings-menu__language-name {
        font-weight: var(--font-weight-medium, 500);
      }

      .settings-menu__language-check {
        margin-left: auto;
        color: var(--color-accent-primary, #2d5a3d);
        font-weight: var(--font-weight-semibold, 600);
      }

      [dir="rtl"] .settings-menu__language-list-inner {
        padding-left: 0;
        padding-right: var(--space-4, 16px);
      }

      [dir="rtl"] .settings-menu__language-selector {
        text-align: right;
      }

      [dir="rtl"] .settings-menu__language-current,
      [dir="rtl"] .settings-menu__language-check {
        margin-left: 0;
        margin-right: auto;
      }

      .settings-menu__item--roadmap {
        background: linear-gradient(135deg, var(--persona-tint, rgba(74, 103, 65, 0.06)), transparent);
        border: 1px dashed var(--persona-primary, #4a6741);
        border-radius: var(--radius-md, 8px);
        cursor: pointer;
        position: relative;
        overflow: hidden;
      }

      .settings-menu__item--roadmap::before {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(135deg, transparent, var(--persona-tint, rgba(74, 103, 65, 0.03)));
        opacity: 0;
        transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .settings-menu__item--roadmap:hover {
        background: linear-gradient(135deg, var(--persona-tint, rgba(74, 103, 65, 0.1)), transparent);
        border-style: solid;
      }

      .settings-menu__item--roadmap:hover::before {
        opacity: 1;
      }

      .settings-menu__item--roadmap .settings-menu__icon {
        color: var(--persona-primary, #4a6741);
      }

      .settings-menu__roadmap-hint {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--persona-primary, #4a6741);
        font-weight: var(--font-weight-medium, 500);
      }

      .settings-menu__roadmap-badge {
        padding: 2px 8px;
        background: linear-gradient(135deg, var(--persona-primary, #4a6741), var(--persona-secondary, #3d5a35));
        color: white;
        font-size: 0.6rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        border-radius: var(--radius-full, 9999px);
        flex-shrink: 0;
      }
  `;
