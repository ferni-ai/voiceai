/**
 * Digital Twin Profile Toggles, Chips, Review & Responsive Styles (Design-Tokenized)
 *
 * @module digital-twin-profile/styles-review
 */

import { DURATION } from '../../config/animation-constants.js';

const TWIN_PROFILE_REVIEW_STYLES = `
    /* Toggle Grid */
    .toggle-grid {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 10px);
    }

    .toggle-option {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 10px);
      cursor: pointer;
    }

    .toggle-option input[type="checkbox"] {
      width: 18px;
      height: 18px;
      accent-color: var(--color-accent-primary);
    }

    .toggle-text {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-base);
      color: var(--color-text-secondary);
    }

    /* Value Chips */
    .values-chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs, 8px);
      margin-bottom: var(--space-sm, 12px);
    }

    .value-chip {
      padding: var(--space-xs, 6px) var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-full, 999px);
      color: var(--color-text-secondary);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .value-chip:hover {
      background: var(--color-bg-tertiary);
      color: var(--color-text-primary);
    }

    .value-chip--selected {
      background: var(--color-accent-glow);
      border-color: var(--color-accent-primary);
      color: var(--color-accent-text);
    }

    .custom-value-input {
      display: flex;
      gap: var(--space-sm, 8px);
      align-items: center;
    }

    .custom-value-input input {
      flex: 1;
      padding: var(--space-xs, 8px) var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
    }

    /* Review Section */
    .review-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: var(--space-sm, 12px);
      margin-bottom: var(--space-lg, 24px);
    }

    .review-card {
      background: var(--color-bg-secondary);
      border-radius: var(--radius-lg, 12px);
      padding: var(--space-md, 16px);
      text-align: center;
    }

    .review-icon {
      font-size: var(--text-2xl);
      display: block;
      margin-bottom: var(--space-xs, 4px);
    }

    .review-stat {
      font-family: 'Plus Jakarta Sans', var(--font-display, sans-serif);
      font-size: var(--text-2xl);
      font-weight: 700;
      color: var(--color-text-primary);
    }

    .review-label {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-2xs);
      color: var(--color-text-muted);
      display: block;
    }

    .review-philosophy {
      background: linear-gradient(135deg, var(--color-accent-subtle), var(--color-tonal-surface1-background));
      border: 1px solid var(--color-glass-chromatic-border);
      border-radius: var(--radius-lg, 12px);
      padding: var(--space-md, 16px);
      margin-bottom: var(--space-md, 16px);
    }

    .review-philosophy h4 {
      font-family: 'Plus Jakarta Sans', var(--font-display, sans-serif);
      font-size: var(--text-sm);
      font-weight: 600;
      color: var(--color-accent-text);
      margin: 0 0 var(--space-xs, 4px);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .review-philosophy p {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-base);
      font-style: italic;
      color: var(--color-text-primary);
      margin: 0;
    }

    .review-phrases {
      margin-bottom: var(--space-lg, 24px);
    }

    .review-phrases h4 {
      font-family: 'Plus Jakarta Sans', var(--font-display, sans-serif);
      font-size: var(--text-sm);
      font-weight: 600;
      color: var(--color-text-muted);
      margin: 0 0 var(--space-sm, 8px);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .phrase-tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs, 6px);
    }

    .phrase-tag {
      padding: var(--space-xs, 4px) var(--space-sm, 10px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-full, 999px);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
    }

    .review-note {
      padding: var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-lg, 12px);
    }

    .review-note p {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin: 0;
      line-height: 1.6;
    }

    /* Responsive */
    @media (max-width: 640px) {
      .profile-container {
        width: 100vw;
        height: 100vh;
        max-height: 100vh;
        border-radius: 0;
      }

      .intro-features {
        grid-template-columns: 1fr;
      }

      .form-row {
        flex-direction: column;
      }

      .review-grid {
        grid-template-columns: repeat(2, 1fr);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .section,
      .profile-container,
      .progress-fill {
        animation: none;
        transition: none;
      }
    }
  `;

export function getTwinProfileReviewStyles(): string {
  return TWIN_PROFILE_REVIEW_STYLES;
}
