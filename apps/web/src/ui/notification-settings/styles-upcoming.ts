/**
 * Notification Settings Upcoming List Styles
 *
 * Verbatim CSS for empty-state CTA, upcoming intro, scheduled check-in cards,
 * priority pills, and action buttons.
 *
 * @module notification-settings/styles-upcoming
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { NotificationCssTokens } from './types.js';

function part1(t: NotificationCssTokens): string {
  return `      .notif-settings__capability-badge {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${t.cPersonaTint15};
        border-radius: var(--radius-full);
        color: var(--color-accent-text);
        margin-bottom: var(--space-2, 8px);
      }

      .notif-settings__capability-badge svg {
        width: 16px;
        height: 16px;
      }

      .notif-settings__capability-name {
        font-family: var(--font-display);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin-bottom: var(--space-1, 4px);
      }

      .notif-settings__capability-desc {
        font-size: ${t.fs10};
        color: var(--color-text-muted);
        line-height: var(--leading-snug, 1.375);
      }

      /* Empty State CTA */
      .notif-settings__empty-cta {
        text-align: center;
      }

      .notif-settings__empty-cta-text {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed, 1.6);
        margin: 0 0 var(--space-4, 16px);
        max-width: 280px;
        margin-left: auto;
        margin-right: auto;
      }

      .notif-settings__empty-tip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px) var(--space-4, 16px);
        background: ${t.cBgSecondary};
        border-radius: var(--radius-lg, 12px);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-secondary);
      }

      .notif-settings__empty-tip svg {
        width: 16px;
        height: 16px;
        color: var(--color-accent-text);
        flex-shrink: 0;
      }

      /* Upcoming Intro Enhancement */
      .notif-settings__upcoming-intro-icon {
        width: 40px;
        height: 40px;
        margin: 0 auto var(--space-2, 8px);
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${t.cPersonaTint10};
        border-radius: var(--radius-full);
        color: var(--color-accent-text);
      }

      .notif-settings__upcoming-intro-icon svg {
        width: 20px;
        height: 20px;
      }

      .notif-settings__upcoming-intro {
        text-align: center;
        margin-bottom: var(--space-4, 16px);
      }

      .notif-settings__upcoming-intro p {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0;
      }

      /* Upcoming list */
      .notif-settings__upcoming-intro {
        margin-bottom: var(--space-4, 16px);
      }

      .notif-settings__upcoming-intro p {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0;
      }

      .notif-settings__upcoming-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .notif-settings__upcoming-item {
        padding: var(--space-4, 16px);
        background: ${t.cBgSecondary};
        border-radius: var(--radius-lg, 12px);
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD}, box-shadow ${DURATION.FAST}ms;
      }

      .notif-settings__upcoming-item:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
      }`;
}

function part2(t: NotificationCssTokens): string {
  return `      .notif-settings__upcoming-header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        margin-bottom: var(--space-3, 12px);
      }

      .notif-settings__upcoming-avatar {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        color: white;
        background: ${t.cPersonaPrimary};
        flex-shrink: 0;
      }

      .notif-settings__upcoming-info {
        flex: 1;
        min-width: 0;
      }

      .notif-settings__upcoming-persona {
        display: block;
        font-family: var(--font-display);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-primary);
      }

      .notif-settings__upcoming-meta {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin-top: var(--space-1);
      }

      .notif-settings__upcoming-channel,
      .notif-settings__upcoming-time {
        display: flex;
        align-items: center;
        gap: var(--space-1);
      }

      .notif-settings__upcoming-channel svg,
      .notif-settings__upcoming-time svg {
        width: 12px;
        height: 12px;
      }

      .notif-settings__upcoming-priority {
        font-size: ${t.fs10};
        font-weight: var(--font-weight-semibold);
        padding: 2px 6px;
        border-radius: var(--radius-sm);
        text-transform: uppercase;
      }

      .notif-settings__upcoming-priority--high {
        background: ${t.cErrGlow};
        color: ${t.cErr};
      }

      .notif-settings__upcoming-priority--medium {
        background: ${t.cWarnGlow};
        color: ${t.cWarn};
      }

      .notif-settings__upcoming-priority--low {
        background: ${t.cSuccessGlow};
        color: ${t.cSuccess};
      }

      .notif-settings__upcoming-preview {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        line-height: 1.5;
        margin: 0 0 var(--space-3, 12px);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .notif-settings__upcoming-actions {
        display: flex;
        gap: var(--space-2, 8px);
      }

      .notif-settings__upcoming-btn {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-2, 8px) var(--space-3, 12px);
        background: ${t.cBgElevated};
        border: none;
        border-radius: var(--radius-md);
        font-family: var(--font-display);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .notif-settings__upcoming-btn svg {
        width: 14px;
        height: 14px;
      }

      .notif-settings__upcoming-btn:hover {
        background: var(--color-background-tertiary);
        color: var(--color-text-primary);
      }

      .notif-settings__upcoming-btn--danger:hover {
        background: var(--color-semantic-error-glow);
        color: var(--color-semantic-error);
      }`;
}

export function getNotificationUpcomingStyles(t: NotificationCssTokens): string {
  return `${part1(t)}\n\n${part2(t)}`;
}
