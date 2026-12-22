/**
 * Notification Settings Capabilities & Empty-Hero Styles
 *
 * Verbatim CSS for section headers, capability rows, quiet-hours note,
 * guardian animation, and capabilities grid.
 *
 * @module notification-settings/styles-capabilities
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { NotificationCssTokens } from './types.js';

function part1(t: NotificationCssTokens): string {
  return `      /* Section Headers */
      .notif-settings__section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--space-3, 12px);
      }

      .notif-settings__section-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1, 4px);
        padding: var(--space-1, 4px) var(--space-2, 8px);
        background: linear-gradient(135deg, ${t.cPersonaTint15}, ${t.cPersonaTint05});
        border-radius: var(--radius-full);
        font-size: ${t.fs10};
        font-weight: var(--font-weight-semibold, 600);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.05em);
        color: var(--color-accent-text);
      }

      /* Capability Rows */
      .notif-settings__capability-row {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px) 0;
        border-bottom: 1px solid ${t.cBorderSubtle05};
      }

      .notif-settings__capability-row:last-child {
        border-bottom: none;
      }

      .notif-settings__capability-icon {
        width: 36px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: var(--radius-lg, 12px);
        flex-shrink: 0;
      }

      .notif-settings__capability-icon svg {
        width: 18px;
        height: 18px;
      }

      .notif-settings__capability-icon--guardian {
        background: ${t.cPersonaTint10};
        color: var(--color-accent-text);
      }

      .notif-settings__capability-icon--ritual {
        background: ${t.cMayaBg};
        color: ${t.cPersonaMaya};
      }

      .notif-settings__capability-icon--streak {
        background: ${t.cJordanBg};
        color: ${t.cPersonaJordan};
      }

      .notif-settings__capability-icon--prediction {
        background: ${t.cPeterBg};
        color: ${t.cPersonaPeter};
      }

      .notif-settings__capability-icon--team {
        background: ${t.cAlexBg};
        color: ${t.cPersonaAlex};
      }

      .notif-settings__capability-icon--email {
        background: ${t.cAlexBg};
        color: ${t.cPersonaAlex};
      }

      .notif-settings__capability-icon--sms {
        background: ${t.cPersonaTint10};
        color: var(--color-accent-text);
      }

      .notif-settings__capability-icon--milestone {
        background: ${t.cNayanBg};
        color: ${t.cPersonaNayan};
      }

      .notif-settings__capability-icon--recap {
        background: ${t.cPeterBg};
        color: ${t.cPersonaPeter};
      }

      /* Row with icon */
      .notif-settings__row-icon {
        width: 36px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${t.cPersonaTint10};
        border-radius: var(--radius-lg, 12px);
        color: var(--color-accent-text);
        flex-shrink: 0;
      }

      .notif-settings__row-icon svg {
        width: 18px;
        height: 18px;
      }

      /* Quiet Hours Note */
      .notif-settings__quiet-note {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px);
        background: ${t.cPersonaTint05};
        border-radius: var(--radius-lg, 12px);
        margin-top: var(--space-4, 16px);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        line-height: var(--leading-relaxed, 1.6);
        font-style: italic;
      }

      .notif-settings__quiet-note svg {
        color: var(--color-accent-text);
        flex-shrink: 0;
        margin-top: 2px;
      }`;
}

function part2(t: NotificationCssTokens): string {
  return `      /* ====== UPCOMING TAB EMPTY STATE ====== */
      
      .notif-settings__empty-hero {
        text-align: center;
        padding: var(--space-4, 16px) 0 var(--space-6, 24px);
      }

      /* Guardian Visual Animation */
      .notif-settings__guardian-visual {
        position: relative;
        width: 80px;
        height: 80px;
        margin: 0 auto var(--space-4, 16px);
      }

      .notif-settings__guardian-ring {
        position: absolute;
        border-radius: 50%;
        border: 2px solid ${t.cPersonaPrimary};
      }

      .notif-settings__guardian-ring--outer {
        inset: 0;
        opacity: 0.15;
        animation: guardianPulseOuter ${t.dGuard} ease-in-out infinite;
      }

      .notif-settings__guardian-ring--inner {
        inset: 12px;
        opacity: 0.25;
        animation: guardianPulseInner ${t.dGuard} ease-in-out infinite ${t.dGuardDelay};
      }

      @keyframes guardianPulseOuter {
        0%, 100% { transform: scale(1); opacity: 0.15; }
        50% { transform: scale(1.1); opacity: 0.25; }
      }

      @keyframes guardianPulseInner {
        0%, 100% { transform: scale(1); opacity: 0.25; }
        50% { transform: scale(1.05); opacity: 0.4; }
      }

      .notif-settings__guardian-icon {
        position: absolute;
        inset: 20px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, ${t.cPersonaTint15}, ${t.cPersonaTint05});
        border-radius: 50%;
        color: var(--color-accent-text);
      }

      .notif-settings__guardian-icon svg {
        width: 24px;
        height: 24px;
      }

      .notif-settings__empty-title {
        font-family: var(--font-display);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-2, 8px);
      }

      .notif-settings__empty-subtitle {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed, 1.6);
        margin: 0;
        max-width: 280px;
        margin: 0 auto;
      }

      /* Superhuman Capabilities Grid */
      .notif-settings__capabilities {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-6, 24px);
      }

      .notif-settings__capability {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding: var(--space-3, 12px);
        background: ${t.cBgSecondary};
        border-radius: var(--radius-lg, 12px);
        opacity: 0;
        transform: translateY(8px);
        animation: capabilitySlide ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
      }

      @keyframes capabilitySlide {
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }`;
}

export function getNotificationCapabilitiesStyles(t: NotificationCssTokens): string {
  return `${part1(t)}\n\n${part2(t)}`;
}
