/**
 * Group Coaching Session Detail & Theme Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module group-coaching/styles-detail
 */

import type { GroupCoachingCssTokens } from './types.js';

function detailPart1(t: GroupCoachingCssTokens): string {
  return `
      .group-coaching__type-icon {
        width: 1.5rem;
        height: 1.5rem;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-accent-text);
      }

      .group-coaching__type-icon svg {
        width: 100%;
        height: 100%;
      }

      .group-coaching__type-info {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .group-coaching__type-name {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .group-coaching__type-desc {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .group-coaching__type-max {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .group-coaching__session-header {
        display: flex;
        align-items: center;
        gap: var(--space-4, 16px);
        margin-bottom: var(--ma-rest, 21px);
      }

      .group-coaching__session-icon-lg {
        width: 3rem;
        height: 3rem;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-accent-text);
      }

      .group-coaching__session-icon-lg svg {
        width: 100%;
        height: 100%;
      }

      .group-coaching__session-meta {
        display: flex;
        flex-direction: column;
        gap: var(--space-1, 4px);
      }

      .group-coaching__session-status-badge {
        display: inline-block;
        padding: var(--space-1, 4px) var(--space-2, 8px);
        font-family: var(--font-body);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium, 500);
        text-transform: capitalize;
        border-radius: var(--radius-full);
      }

      .group-coaching__session-status-badge--waiting {
        background: ${t.warningBg};
        color: white;
      }

      .group-coaching__session-status-badge--active {
        background: ${t.successBg};
        color: white;
      }

      .group-coaching__session-id {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .group-coaching__invite {
        margin-bottom: var(--ma-rest, 21px);
      }

      .group-coaching__invite-link {
        display: flex;
        gap: var(--space-2, 8px);
      }

      .group-coaching__invite-link input {
        flex: 1;
        padding: var(--space-2, 8px) var(--space-3, 12px);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-md);
        color: var(--color-text-primary);
      }

      .group-coaching__copy-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
        border: none;
        border-radius: var(--radius-md);
        cursor: pointer;
      }

      .group-coaching__copy-btn svg {
        width: 16px;
        height: 16px;
      }
`;
}

function detailPart2(t: GroupCoachingCssTokens): string {
  return `
      .group-coaching__participant {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: var(--space-2, 8px) var(--space-3, 12px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md);
        margin-bottom: var(--space-1, 4px);
      }

      .group-coaching__participant--active {
        border-left: 3px solid var(--color-semantic-success);
      }

      .group-coaching__participant-name {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
      }

      .group-coaching__participant-role {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        text-transform: capitalize;
      }

      .group-coaching__session-actions {
        margin-top: var(--ma-rest, 21px);
      }

      .group-coaching__start-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        width: 100%;
        padding: var(--space-3, 12px);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
        border: none;
        border-radius: var(--radius-lg);
        cursor: pointer;
      }

      .group-coaching__start-btn svg {
        width: 16px;
        height: 16px;
      }

      .group-coaching__loading,
      .group-coaching__error {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: var(--ma-vastness, 89px) var(--ma-rest, 21px);
      }

      .group-coaching__spinner {
        width: 32px;
        height: 32px;
        border: 3px solid var(--color-border-subtle);
        border-top-color: var(--color-accent-primary);
        border-radius: 50%;
        animation: group-spin ${t.spinDuration} linear infinite;
        margin-bottom: var(--ma-breath, 13px);
      }

      @keyframes group-spin {
        to { transform: rotate(360deg); }
      }

      .group-coaching__loading p,
      .group-coaching__error p {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        margin: 0 0 var(--ma-breath, 13px) 0;
      }

      .group-coaching__retry {
        padding: var(--space-2, 8px) var(--space-4, 16px);
        background: var(--color-background-tertiary);
        color: var(--color-text-primary);
        border: none;
        border-radius: var(--radius-md);
        cursor: pointer;
      }

      /* Dark Theme */
      [data-theme="midnight"] .group-coaching__wrapper {
        background: ${t.midnightElevatedBg};
      }

      [data-theme="midnight"] .group-coaching__title,
      [data-theme="midnight"] .group-coaching__session-type,
      [data-theme="midnight"] .group-coaching__type-name,
      [data-theme="midnight"] .group-coaching__participant-name {
        color: ${t.midnightTextPrimary};
      }

      [data-theme="midnight"] .group-coaching__session,
      [data-theme="midnight"] .group-coaching__type,
      [data-theme="midnight"] .group-coaching__participant {
        background: ${t.midnightBgSecondary};
      }

      @media (max-width: 480px) {
        .group-coaching__wrapper {
          max-width: 100%;
          border-radius: var(--radius-xl) var(--radius-xl) 0 0;
          margin-top: auto;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .group-coaching,
        .group-coaching__wrapper,
        .group-coaching__type,
        .group-coaching__session {
          transition: none ${t.imp};
        }

        .group-coaching__spinner {
          animation: none;
        }
      }
    `;
}

export function getGroupCoachingDetailStyles(t: GroupCoachingCssTokens): string {
  return detailPart1(t) + detailPart2(t);
}
