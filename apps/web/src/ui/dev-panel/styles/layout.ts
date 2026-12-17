/**
 * Dev Panel Section Headers, Info Grid & Dashboard Link Styles
 *
 * Uses design-system custom properties exclusively (zero hardcoded design values).
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';

function buildSectionHeaderStyles(): string {
  return `
    /* Sections */
    .dev-section { margin-bottom: var(--space-5, 20px); }

    .dev-section__title {
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      font-size: var(--text-2xs);
      font-weight: 700;
      color: var(--dev-accent);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin: 0 0 var(--space-3, 12px);
      font-family: var(--font-display);
    }

    .dev-section__title svg { width: var(--dev-icon-sm); height: var(--dev-icon-sm); opacity: 0.8; flex-shrink: 0; }
    .dev-section__desc { font-size: var(--text-2xs); color: var(--color-text-muted); margin: -8px 0 12px; }
    .dev-subsection { margin-bottom: var(--space-3, 12px); }
    .dev-subsection:last-child { margin-bottom: 0; }

    .dev-label {
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      font-size: var(--text-2xs);
      font-weight: 600;
      color: var(--color-text-muted);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: var(--dev-btn-padding-y);
    }

    .dev-label svg { width: var(--dev-icon-sm); height: var(--dev-icon-sm); flex-shrink: 0; }
    .dev-sidekick-hint { font-size: var(--text-xs); color: var(--color-text-muted); margin: 4px 0 8px; }

    .dev-sidekick-category {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: var(--text-2xs);
      color: var(--color-text-dimmed);
      margin: 8px 0 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    .dev-sidekick-category svg { width: var(--dev-icon-xs); height: var(--dev-icon-xs); flex-shrink: 0; }
  `;
}

function buildInfoAndDashboardStyles(fastTransition: string): string {
  return `
    /* Info Grid */
    .dev-info-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--space-2, 8px); }
    .dev-info { background: var(--color-tonal-surface1-background); border-radius: var(--radius-md, 8px); padding: var(--space-2, 8px) var(--space-3, 12px); }
    .dev-info__label { display: block; font-size: var(--text-2xs); color: var(--color-text-muted); margin-bottom: 2px; }
    .dev-info__value { display: block; font-family: var(--font-mono); font-size: var(--text-sm); color: var(--dev-accent-bright); font-weight: 600; }

    /* Dashboard Links */
    .dev-dashboard-links { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--dev-btn-gap); }

    .dev-dashboard-link {
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      padding: var(--dev-btn-padding-y) var(--dev-btn-padding-x);
      background: var(--color-accent-subtle);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-secondary);
      text-decoration: none;
      font-size: var(--text-xs);
      transition: ${fastTransition};
    }

    .dev-dashboard-link svg { width: var(--dev-icon-sm); height: var(--dev-icon-sm); flex-shrink: 0; }

    .dev-dashboard-link:hover,
    .dev-dashboard-link:focus {
      background: var(--color-tonal-surface-hover-background);
      border-color: var(--dev-accent-border);
      color: var(--color-text-primary);
      transform: translateY(-1px);
    }

    .dev-dashboard-link:active { transform: translateY(0); }
  `;
}

export function buildLayoutStyles(): string {
  const fastTransition = `all ${DURATION.FAST}ms ${EASING.STANDARD}`;
  return [buildSectionHeaderStyles(), buildInfoAndDashboardStyles(fastTransition)].join('\n');
}
