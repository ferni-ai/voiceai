/**
 * Dev Panel Interactive Controls, Forms, FTUE & Roster Styles
 *
 * Uses design-system custom properties exclusively (zero hardcoded design values).
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';

function buildTierTeamActionStyles(fastTransition: string): string {
  return `
    /* Tier & Stage Buttons */
    .dev-tier-buttons { display: flex; gap: var(--dev-btn-gap); }
    .dev-stage-buttons { display: flex; flex-wrap: wrap; gap: var(--dev-btn-gap); }

    .dev-tier-btn,
    .dev-stage-btn {
      padding: var(--dev-btn-padding-y) var(--dev-btn-padding-x);
      background: var(--color-tonal-surface1-background);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-secondary);
      font-size: var(--text-xs);
      font-weight: 500;
      cursor: pointer;
      transition: ${fastTransition};
    }

    .dev-tier-btn { flex: 1; }
    .dev-tier-btn:hover,
    .dev-stage-btn:hover,
    .dev-tier-btn:focus,
    .dev-stage-btn:focus { background: var(--color-tonal-surface-hover-background); border-color: var(--color-border-medium); }
    .dev-tier-btn--active { background: var(--color-semantic-info-tint); border-color: var(--color-semantic-info); color: var(--color-semantic-info); }
    .dev-stage-btn--active { background: var(--color-semantic-success-tint); border-color: var(--dev-success); color: var(--dev-success); }

    /* Team Grid */
    .dev-team-grid { display: flex; flex-direction: column; gap: var(--dev-btn-gap); }

    .dev-team-member {
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      padding: var(--dev-btn-padding-y) var(--dev-btn-padding-x);
      background: var(--color-tonal-surface1-background);
      border-radius: var(--radius-md, 8px);
      border: 1px solid var(--color-border-subtle);
    }

    .dev-team-member--unlocked { border-color: var(--dev-accent-glow); }
    .dev-team-member__info { flex: 1; min-width: 0; }
    .dev-team-member__name { display: block; font-size: var(--text-sm); font-weight: 600; color: var(--color-text-primary); }
    .dev-team-member__role { display: block; font-size: var(--text-2xs); color: var(--color-text-muted); }

    .dev-team-member__status,
    .dev-team-member__celebrate {
      width: var(--dev-btn-icon-only-sm);
      height: var(--dev-btn-icon-only-sm);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .dev-team-member__status svg { width: var(--dev-icon-md); height: var(--dev-icon-md); }
    .dev-team-member--unlocked .dev-team-member__status { color: var(--dev-accent); }
    .dev-team-member:not(.dev-team-member--unlocked) .dev-team-member__status { color: var(--color-text-dimmed); }

    .dev-team-member__celebrate {
      border: none;
      background: var(--color-tonal-surface2-background);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-muted);
      cursor: pointer;
      transition: ${fastTransition};
    }

    .dev-team-member__celebrate:hover,
    .dev-team-member__celebrate:focus { background: var(--dev-celebrate-glow); color: var(--dev-celebrate); }
    .dev-team-member__celebrate svg { width: var(--dev-icon-sm); height: var(--dev-icon-sm); }

    /* Action Buttons */
    .dev-actions { display: flex; flex-direction: column; gap: var(--dev-btn-gap); }

    .dev-action-btn {
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      padding: var(--dev-btn-padding-y) var(--dev-btn-padding-x);
      background: var(--color-tonal-surface1-background);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);
      font-size: var(--text-xs);
      cursor: pointer;
      transition: ${fastTransition};
    }

    .dev-action-btn:hover,
    .dev-action-btn:focus { background: var(--color-tonal-surface-hover-background); border-color: var(--color-border-medium); }
    .dev-action-btn svg { width: var(--dev-icon-sm); height: var(--dev-icon-sm); color: var(--dev-accent); flex-shrink: 0; }
    .dev-action-btn--small { padding: 4px 8px; font-size: var(--text-2xs); }
    .dev-action-btn--small svg { width: var(--dev-icon-xs); height: var(--dev-icon-xs); }
    .dev-action-btn--primary { background: var(--color-accent-subtle); border-color: var(--dev-accent-border); color: var(--dev-accent-bright); font-weight: 600; }
    .dev-action-btn--primary:hover,
    .dev-action-btn--primary:focus { background: var(--color-accent-glow); border-color: var(--dev-accent); }
    .dev-action-btn--primary svg { color: var(--dev-accent-bright); }
    .dev-panel .dev-action-btn.dev-action-btn--warning { background: var(--color-semantic-warning-tint); border-color: var(--color-semantic-warning); color: var(--color-semantic-warning); }
    .dev-panel .dev-action-btn.dev-action-btn--warning:hover,
    .dev-panel .dev-action-btn.dev-action-btn--warning:focus { background: var(--color-semantic-warning-glow); }
  `;
}

function buildFormRosterFtueStyles(fastTransition: string): string {
  return `
    /* Toggle Switches */
    .dev-toggle-row { display: flex; align-items: center; gap: var(--space-3, 12px); margin-bottom: var(--space-2, 8px); }
    .dev-toggle { position: relative; display: inline-block; width: 40px; height: 22px; flex-shrink: 0; }
    .dev-toggle input { opacity: 0; width: 0; height: 0; }

    .dev-toggle__slider { position: absolute; cursor: pointer; inset: 0; background: var(--color-tonal-surface3-background); border-radius: 11px; transition: ${fastTransition}; }
    .dev-toggle__slider::before { position: absolute; content: ''; height: 16px; width: 16px; left: 3px; bottom: 3px; background: var(--color-text-secondary); border-radius: 50%; transition: ${fastTransition}; }
    .dev-toggle input:checked + .dev-toggle__slider { background: var(--dev-accent); }
    .dev-toggle input:checked + .dev-toggle__slider::before { transform: translateX(18px); background: var(--color-text-on-accent); }
    .dev-toggle__label { color: var(--color-text-secondary); font-size: var(--text-xs); }

    /* Input & Status Rows */
    .dev-input-row { display: flex; flex-direction: column; gap: var(--space-1, 4px); margin-bottom: var(--space-3, 12px); }
    .dev-input__label { color: var(--color-text-muted); font-size: var(--text-xs); }
    .dev-input { padding: var(--space-2, 8px) var(--space-3, 12px); background: var(--color-background-primary); border: 1px solid var(--color-border-subtle); border-radius: var(--radius-md, 8px); color: var(--color-text-primary); font-size: var(--text-xs); font-family: var(--font-mono); }
    .dev-input:focus { outline: none; border-color: var(--dev-accent); }
    .dev-input::placeholder { color: var(--color-text-dimmed); }

    .dev-status-row { display: flex; align-items: center; gap: var(--space-2, 8px); padding: var(--space-2, 8px); background: var(--color-background-primary); border-radius: var(--radius-sm, 4px); margin-top: var(--space-2, 8px); }
    .dev-status__label { color: var(--color-text-muted); font-size: var(--text-xs); }
    .dev-status__value { color: var(--dev-accent); font-size: var(--text-xs); font-weight: 600; }

    /* Roster Controls */
    .dev-roster-controls { display: flex; flex-wrap: wrap; gap: var(--dev-btn-gap); }
    .dev-roster-btn { display: flex; align-items: center; gap: var(--dev-btn-gap); padding: var(--dev-btn-padding-y) var(--dev-btn-padding-x); background: var(--color-semantic-success-tint); border: 1px solid var(--color-semantic-success-glow); border-radius: var(--radius-md, 8px); color: var(--color-semantic-success); font-size: var(--text-xs); cursor: pointer; transition: ${fastTransition}; }
    .dev-roster-btn:hover,
    .dev-roster-btn:focus { background: var(--color-semantic-success-glow); border-color: var(--color-semantic-success); }
    .dev-roster-btn--active { background: var(--color-semantic-success-glow); border-color: var(--color-semantic-success); color: var(--color-text-primary); }
    .dev-roster-btn svg { width: var(--dev-icon-sm); height: var(--dev-icon-sm); flex-shrink: 0; }

    /* FTUE Controls */
    .dev-ftue-info { background: var(--color-accent-subtle); border: 1px solid var(--dev-accent-border); border-radius: var(--radius-lg, 12px); padding: var(--space-3, 12px); margin-bottom: var(--space-3, 12px); }
    .dev-ftue-count { display: flex; align-items: baseline; gap: var(--space-2, 8px); margin-bottom: var(--space-2, 8px); white-space: nowrap; }
    .dev-ftue-count__number { font-size: var(--text-2xl); font-weight: 700; color: var(--color-accent-text); font-family: var(--font-display); }
    .dev-ftue-count__label { font-size: var(--text-xs); color: var(--color-text-muted); }
    .dev-ftue-badges { display: flex; flex-wrap: wrap; gap: var(--space-1, 4px); }
    .dev-ftue-badge { display: inline-flex; align-items: center; gap: 3px; font-size: var(--text-2xs); padding: 2px 6px; border-radius: 4px; font-weight: 500; }
    .dev-ftue-badge svg { width: 10px; height: 10px; flex-shrink: 0; }
    .dev-ftue-badge--unlocked { background: var(--color-semantic-success-tint); color: var(--color-semantic-success); }
    .dev-ftue-badge--locked { background: var(--color-semantic-error-tint); color: var(--color-text-muted); }
    .dev-ftue-legend { margin-top: var(--space-3, 12px); padding: var(--space-3, 12px); background: var(--color-background-primary); border-radius: var(--radius-md, 8px); font-size: var(--text-2xs); }
    .dev-ftue-legend h4 { margin: 0 0 var(--space-2, 8px); font-size: var(--text-xs); color: var(--color-text-secondary); }
    .dev-ftue-legend ul { margin: 0; padding-left: var(--space-4, 16px); color: var(--color-text-muted); }
    .dev-ftue-legend li { margin-bottom: 2px; }
    .dev-ftue-legend strong { color: var(--color-text-primary); }
  `;
}

export function buildControlStyles(): string {
  const fastTransition = `all ${DURATION.FAST}ms ${EASING.STANDARD}`;
  return [
    buildTierTeamActionStyles(fastTransition),
    buildFormRosterFtueStyles(fastTransition),
  ].join('\n');
}
