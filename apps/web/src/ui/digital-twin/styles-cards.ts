/**
 * Digital Twin Cards & Action Button Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/digital-twin/styles-cards
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { DigitalTwinCssTokens } from './types.js';

function part1(t: DigitalTwinCssTokens): string {
  return `  }

  .digital-twin-feature__icon svg {
    width: 18px;
    height: 18px;
  }

  .digital-twin-feature__text h4 {
    font-size: ${t.fs14};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0 0 var(--space-1, 4px);
  }

  .digital-twin-feature__text p {
    font-size: ${t.fs13};
    color: var(--color-text-secondary, ${t.cTextSecondary});
    margin: 0;
    line-height: 1.5;
  }

  /* Twin cards */
  .digital-twin-list {
    display: grid;
    gap: var(--space-3, 12px);
  }

  .digital-twin-card {
    display: flex;
    align-items: center;
    gap: var(--space-4, 16px);
    padding: var(--space-4, 16px);
    background: var(--color-background-elevated, ${t.cBgElevated});
    border: 1px solid var(--color-border-subtle, ${t.cWarm08});
    border-radius: var(--radius-lg, 12px);
    cursor: pointer;
    transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
  }

  .digital-twin-card:hover {
    border-color: var(--color-accent, ${t.cAccent});
    box-shadow: var(--shadow-md, 0 4px 6px -1px ${t.cBlack10});
    transform: translateY(-2px);
  }

  .digital-twin-card__avatar {
    width: 52px;
    height: 52px;
    flex-shrink: 0;
    background: linear-gradient(135deg, var(--color-accent, ${t.cAccent}), var(--color-ferni, ${t.cFerni}));
    border-radius: var(--radius-lg, 12px);
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
    position: relative;
  }

  .digital-twin-card__avatar > svg:first-child {
    width: 24px;
    height: 24px;
  }

  /* Streak badge */
  .digital-twin-card__streak {
    position: absolute;
    bottom: -6px;
    right: -6px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px 6px;
    background: linear-gradient(135deg, ${t.cStreak0}, ${t.cStreak1});
    color: white;
    font-size: ${t.fs11};
    font-weight: 700;
    border-radius: var(--radius-full, 9999px);
    box-shadow: ${t.shStreak};
    white-space: nowrap;
  }

  .digital-twin-card__streak svg {
    width: 12px;
    height: 12px;
  }

  .digital-twin-card__info {
    flex: 1;
    min-width: 0;
  }

  .digital-twin-card__name {
    font-size: ${t.fs16};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0 0 var(--space-1, 4px);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }`;
}

function part2(t: DigitalTwinCssTokens): string {
  return `
  .digital-twin-card__meta {
    font-size: ${t.fs13};
    color: var(--color-text-muted, ${t.cTextMuted});
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
  }

  .digital-twin-card__stat {
    display: flex;
    align-items: center;
    gap: var(--space-1, 4px);
  }

  .digital-twin-card__stat svg {
    width: 14px;
    height: 14px;
  }

  .digital-twin-card__action {
    flex-shrink: 0;
    color: var(--color-accent, ${t.cAccent});
  }

  .digital-twin-card__action svg {
    width: 20px;
    height: 20px;
  }

  /* Create button */
  .digital-twin-create-btn {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2, 8px);
    padding: var(--space-4, 16px) var(--space-6, 24px);
    background: linear-gradient(135deg, var(--color-accent, ${t.cAccent}), var(--color-ferni, ${t.cFerni}));
    color: white;
    font-size: ${t.fs15};
    font-weight: 600;
    border: none;
    border-radius: var(--radius-lg, 12px);
    cursor: pointer;
    transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
  }

  .digital-twin-create-btn:hover {
    transform: translateY(-2px);
    box-shadow: ${t.shCreateHover};
  }

  .digital-twin-create-btn svg {
    width: 18px;
    height: 18px;
  }

  /* Add new twin button (when twins exist) */
  .digital-twin-add-btn {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2, 8px);
    padding: var(--space-3, 12px);
    background: transparent;
    color: var(--color-accent, ${t.cAccent});
    font-size: ${t.fs14};
    font-weight: 500;
    border: 1px dashed var(--color-accent, ${t.cAccent});
    border-radius: var(--radius-lg, 12px);
    cursor: pointer;
    margin-top: var(--space-3, 12px);
    transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
  }

  .digital-twin-add-btn:hover {
    background: var(--color-accent-subtle, ${t.cAccent10});
  }

  .digital-twin-add-btn svg {
    width: 16px;
    height: 16px;
  }

  /* Section headers */
  .digital-twin-section-header {
    font-size: ${t.fs12};
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--color-text-muted, ${t.cTextMuted});
    margin-bottom: var(--space-3, 12px);
    padding-left: var(--space-1, 4px);
  }

  /* Auto-capture card */
  .digital-twin-capture-card {
    background: var(--color-tonal-surface1-background);`;
}

export function getDigitalTwinCardStyles(t: DigitalTwinCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
