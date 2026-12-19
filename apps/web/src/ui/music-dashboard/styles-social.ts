/**
 * Music Dashboard Social, Shareable Cards & Empty/Error State Styles
 *
 * @module music-dashboard/styles-social
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

function socialStatsStyles(): string {
  return `      /* Social Stats */
      .music-dashboard__social {
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl);
        padding: var(--space-4);
      }

      .music-dashboard__social-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: var(--space-2);
        margin-bottom: var(--space-3);
      }

      .music-dashboard__social-stat {
        text-align: center;
        padding: var(--space-3);
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg);
        position: relative;
      }

      .music-dashboard__social-stat--rank {
        grid-column: span 2;
        background: linear-gradient(135deg, 
          var(--persona-tint),
          var(--color-background-elevated)
        );
      }

      .music-dashboard__social-value {
        display: block;
        font-family: var(--font-display);
        font-size: var(--text-2xl);
        font-weight: var(--font-weight-bold);
        color: var(--persona-text);
      }

      .music-dashboard__social-stat--rank .music-dashboard__social-value {
        font-size: var(--text-4xl);
      }

      .music-dashboard__social-label {
        display: block;
        font-size: var(--text-2xs);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider);
      }

      .music-dashboard__social-change {
        position: absolute;
        top: var(--space-2);
        right: var(--space-2);
        font-size: var(--text-2xs);
        font-weight: var(--font-weight-semibold);
      }

      .music-dashboard__social-change.up {
        color: var(--color-semantic-success);
      }

      .music-dashboard__social-change.down {
        color: var(--color-semantic-error);
      }

      .music-dashboard__leaderboard-btn {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2);
        padding: var(--space-3);
        background: transparent;
        color: var(--persona-text);
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-base);
        border: 2px solid var(--persona-primary);
        border-radius: var(--radius-lg);
        cursor: pointer;
        transition: background ${DURATION.FAST}ms ${EASING.STANDARD},
                    color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .music-dashboard__leaderboard-btn:hover {
        background: var(--persona-primary);
        color: var(--color-text-inverse);
      }

      .music-dashboard__leaderboard-btn svg {
        width: 16px;
        height: 16px;
      }
`;
}

function shareableCardsStyles(): string {
  return `      /* Shareable Cards */
      .music-dashboard__share {
        background: linear-gradient(135deg, 
          var(--color-accent-subtle),
          var(--color-background-secondary)
        );
        border-radius: var(--radius-xl);
        padding: var(--space-4);
      }

      .music-dashboard__share-intro {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-3) 0;
      }

      .music-dashboard__share-buttons {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .music-dashboard__share-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2);
        padding: var(--space-3);
        background: var(--color-background-elevated);
        color: var(--color-text-primary);
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-base);
        border: var(--glass-border-subtle);
        border-radius: var(--radius-lg);
        cursor: pointer;
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD},
                    box-shadow ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .music-dashboard__share-btn:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
      }

      .music-dashboard__share-btn svg {
        width: 16px;
        height: 16px;
        color: var(--persona-text);
      }
`;
}

function emptyAndErrorStyles(): string {
  return `      /* Empty & Loading States */
      .music-dashboard__empty,
      .music-dashboard__loading,
      .music-dashboard__error {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-8) var(--space-4);
        text-align: center;
      }

      .music-dashboard__empty-intro {
        text-align: center;
        padding: var(--space-4) 0;
      }

      .music-dashboard__empty-intro h3 {
        font-family: var(--font-display);
        font-size: var(--text-xl);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-2) 0;
      }

      .music-dashboard__empty-intro p {
        font-size: var(--text-base);
        color: var(--color-text-secondary);
        margin: 0;
        line-height: var(--leading-normal);
      }

      .music-dashboard__empty-cta {
        text-align: center;
        padding: var(--space-4) 0 var(--space-2);
      }

      /* Compact Music Sources (empty state) */
      .music-sources--compact {
        margin: var(--space-4) 0;
      }

      .music-sources__intro {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        margin: 0 0 var(--space-3) 0;
        line-height: var(--leading-snug);
      }

      .music-dashboard__empty-icon,
      .music-dashboard__error-icon {
        width: 64px;
        height: 64px;
        color: var(--color-text-secondary);
        margin-bottom: var(--space-4);
        opacity: 0.5;
      }

      .music-dashboard__empty-intro .music-dashboard__empty-icon {
        margin: 0 auto var(--space-3);
        width: 48px;
        height: 48px;
        opacity: 0.6;
      }

      .music-dashboard__empty h3 {
        font-family: var(--font-display);
        font-size: var(--text-xl);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-2) 0;
      }

      .music-dashboard__empty p,
      .music-dashboard__error-title {
        font-size: var(--text-base);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-2) 0;
        line-height: var(--leading-normal);
      }

      .music-dashboard__empty-hint,
      .music-dashboard__error-hint {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        margin-bottom: var(--space-4);
      }

      .music-dashboard__cta {
        padding: var(--space-3) var(--space-5);
        background: var(--persona-primary);
        color: var(--color-text-inverse);
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-base);
        border: none;
        border-radius: var(--radius-full);
        cursor: pointer;
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD},
                    box-shadow ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .music-dashboard__cta:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-glow);
      }
`;
}

export function getMusicSocialStyles(): string {
  return [socialStatsStyles(), shareableCardsStyles(), emptyAndErrorStyles()].join('\n');
}
