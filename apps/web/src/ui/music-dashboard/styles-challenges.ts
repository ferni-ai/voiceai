/**
 * Music Dashboard Daily Challenge & Time Machine Styles
 *
 * @module music-dashboard/styles-challenges
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

function dailyChallengeStyles(): string {
  return `      /* ============================================================ */
      /* NEW FEATURE STYLES - Daily Challenge, Time Machine, Social   */
      /* ============================================================ */

      /* Daily Challenge */
      .music-dashboard__daily-challenge {
        background: linear-gradient(135deg, 
          var(--persona-tint),
          var(--color-background-secondary)
        );
        border-radius: var(--radius-xl);
        padding: var(--space-4);
      }

      .music-dashboard__challenge-card {
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg);
        padding: var(--space-4);
        box-shadow: var(--shadow-sm);
      }

      .music-dashboard__challenge-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: var(--space-2);
      }

      .music-dashboard__challenge-type {
        font-size: var(--text-2xs);
        font-weight: var(--font-weight-semibold);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider);
        color: var(--color-text-muted);
      }

      .music-dashboard__challenge-xp {
        font-size: var(--text-xs);
        font-weight: var(--font-weight-bold);
        color: var(--persona-text);
        background: var(--persona-tint);
        padding: var(--space-1) var(--space-2);
        border-radius: var(--radius-full);
      }

      .music-dashboard__challenge-title {
        font-family: var(--font-display);
        font-size: var(--text-lg);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-1) 0;
      }

      .music-dashboard__challenge-desc {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-3) 0;
      }

      .music-dashboard__challenge-btn {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2);
        padding: var(--space-3);
        background: var(--persona-primary);
        color: var(--color-text-inverse);
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-base);
        border: none;
        border-radius: var(--radius-lg);
        cursor: pointer;
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD},
                    box-shadow ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .music-dashboard__challenge-btn:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-glow);
      }

      .music-dashboard__challenge-btn svg {
        width: 16px;
        height: 16px;
      }

      .music-dashboard__streak-badge {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2);
        margin-top: var(--space-3);
        padding: var(--space-2) var(--space-3);
        background: linear-gradient(135deg, var(--color-semantic-error), var(--color-semantic-warning));
        color: var(--color-text-inverse);
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-sm);
        border-radius: var(--radius-full);
      }

      .music-dashboard__streak-badge svg {
        width: 16px;
        height: 16px;
      }
`;
}

function timeMachineStyles(): string {
  return `      /* Time Machine */
      .music-dashboard__time-machine {
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl);
        padding: var(--space-4);
      }

      .music-dashboard__time-intro {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-3) 0;
      }

      .music-dashboard__time-entries {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .music-dashboard__time-entry {
        background: var(--color-background-elevated);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
      }

      .music-dashboard__time-entry--mastered {
        border-left: 3px solid var(--persona-primary);
      }

      .music-dashboard__time-category {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin-bottom: var(--space-1);
      }

      .music-dashboard__time-icon {
        width: 16px;
        height: 16px;
        color: var(--color-text-secondary);
      }

      .music-dashboard__time-name {
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
      }

      .music-dashboard__time-bar {
        height: 4px;
        background: var(--color-border-subtle);
        border-radius: var(--radius-xs);
        overflow: hidden;
      }

      .music-dashboard__time-fill {
        height: 100%;
        background: var(--persona-primary);
        border-radius: var(--radius-xs);
        transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
      }

      .music-dashboard__time-badge {
        font-size: var(--text-2xs);
        font-weight: var(--font-weight-semibold);
        text-transform: uppercase;
        color: var(--persona-text);
        margin-left: auto;
      }
`;
}

export function getMusicChallengeStyles(): string {
  return [dailyChallengeStyles(), timeMachineStyles()].join('\n');
}
