/**
 * Calendar Settings Base Layout, Status & Action Styles
 *
 * 100% design-system token driven.
 *
 * @module calendar-settings/styles-base
 */

import { prefersReducedMotion } from '../../config/animation-constants.js';

const CALENDAR_BASE_STATIC_STYLES = `
    .calendar-settings {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--ma-rest);
      background: var(--color-utility-backdrop);
      opacity: 0;
      visibility: hidden;
      transition: opacity var(--duration-slow) var(--ease-standard), visibility var(--duration-slow);
    }

    .calendar-settings--visible {
      opacity: 1;
      visibility: visible;
    }

    .calendar-settings__wrapper {
      width: 100%;
      max-width: min(400px, 100%);
      background: var(--color-background-elevated);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-xl);
      box-shadow: var(--shadow-2xl);
      transition: transform var(--duration-slow) var(--ease-spring);
    }

    .calendar-settings--visible .calendar-settings__wrapper {
      transform: scale(1);
    }

    .calendar-settings__header {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--ma-rest) var(--ma-silence);
      border-bottom: 1px solid var(--color-border-subtle);
    }

    .calendar-settings__icon {
      width: 24px;
      height: 24px;
      color: var(--color-accent-primary);
    }

    .calendar-settings__icon svg {
      width: 100%;
      height: 100%;
    }

    .calendar-settings__title {
      flex: 1;
      font-family: var(--font-display);
      font-size: var(--text-lg);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      margin: 0;
    }

    .calendar-settings__close {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      background: var(--color-background-tertiary);
      border: none;
      border-radius: var(--radius-full);
      color: var(--color-text-secondary);
      cursor: pointer;
      transition: all var(--duration-fast) var(--ease-standard);
    }

    .calendar-settings__close:hover {
      background: var(--color-background-secondary);
      color: var(--color-text-primary);
    }

    .calendar-settings__close svg {
      width: 16px;
      height: 16px;
    }

    .calendar-settings__content {
      padding: var(--ma-rest) var(--ma-silence);
    }

    .calendar-settings__status {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--ma-breath);
      border-radius: var(--radius-lg);
      margin-bottom: var(--ma-rest);
    }

    .calendar-settings__status--connected {
      background: var(--persona-tint);
    }

    .calendar-settings__status--disconnected {
      background: var(--color-background-secondary);
    }

    .calendar-settings__status-icon {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-background-elevated);
      border-radius: var(--radius-full);
      flex-shrink: 0;
    }

    .calendar-settings__status--connected .calendar-settings__status-icon,
    .calendar-settings__status-icon--success {
      color: var(--color-semantic-success);
    }

    .calendar-settings__status--disconnected .calendar-settings__status-icon {
      color: var(--color-text-muted);
    }

    .calendar-settings__status-icon svg {
      width: 16px;
      height: 16px;
    }

    .calendar-settings__status-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .calendar-settings__status-label {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-primary);
    }

    .calendar-settings__status-detail {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
    }

    .calendar-settings__info {
      display: flex;
      justify-content: space-between;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--color-border-subtle);
    }

    .calendar-settings__info:last-of-type {
      margin-bottom: var(--ma-rest);
    }

    .calendar-settings__info-label {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-muted);
    }

    .calendar-settings__info-value {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-primary);
    }

    .calendar-settings__services {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      margin-bottom: var(--ma-rest);
      padding: var(--space-3);
      background: var(--color-background-secondary);
      border-radius: var(--radius-lg);
    }

    .calendar-settings__service {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }

    .calendar-settings__service-icon {
      width: 20px;
      height: 20px;
      color: var(--color-text-muted);
    }

    .calendar-settings__service-icon svg {
      width: 100%;
      height: 100%;
    }

    .calendar-settings__service-name {
      flex: 1;
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-primary);
    }

    .calendar-settings__service-status {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      font-weight: var(--font-weight-medium);
      padding: 2px 8px;
      border-radius: var(--radius-full);
    }

    .calendar-settings__service-status--active {
      background: var(--color-semantic-success-tint);
      color: var(--color-semantic-success);
    }

    .calendar-settings__benefits {
      margin-bottom: var(--ma-rest);
    }

    .calendar-settings__benefits h3 {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-primary);
      margin: 0 0 var(--space-2) 0;
    }

    .calendar-settings__benefits ul {
      margin: 0;
      padding: 0 0 0 var(--space-4);
      list-style: disc;
    }

    .calendar-settings__benefits li {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      margin-bottom: var(--space-1);
      line-height: 1.5;
    }

    .calendar-settings__native {
      padding: var(--space-4);
      background: var(--persona-tint);
      border-radius: var(--radius-lg);
      margin-bottom: var(--ma-rest);
    }

    .calendar-settings__native-header {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin-bottom: var(--space-2);
    }

    .calendar-settings__native-description {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      margin: 0;
      line-height: 1.5;
    }
`;

export function getCalendarBaseStyles(): string {
  const initialTransform = prefersReducedMotion() ? 'none' : 'scale(0.95)';
  return `${CALENDAR_BASE_STATIC_STYLES}
    .calendar-settings__wrapper { transform: ${initialTransform}; }
    .calendar-settings--visible .calendar-settings__wrapper { transform: scale(1); }
  `;
}
