/**
 * Heatmap, Timeline, Team, Dreams & Media Styles for "Your Year with Ferni"
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module ui/your-year-with-ferni/styles-sections
 */

import type { YourYearCssTokens } from './types.js';

function heatmapAndTimelineStyles(t: YourYearCssTokens): string {
  return `

      /* Heat Map */
      .your-year-heatmap {
        display: flex;
        gap: 3px;
        padding: var(--space-4, 16px);
        background: ${t.bgElevated};
        border: 1px solid ${t.borderSubtle};
        border-radius: var(--radius-lg, 12px);
        overflow-x: auto;
      }

      .heatmap-week {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }

      .heatmap-day {
        width: 12px;
        height: 12px;
        border-radius: var(--radius-sm, 4px);
        background: ${t.bgTertiary};
        transition: background ${t.durFast} var(--ease-out);
      }

      .heatmap-day[data-intensity="1"] { background: ${t.ferniSubtle15}; }
      .heatmap-day[data-intensity="2"] { background: ${t.heatmapLevel2}; }
      .heatmap-day[data-intensity="3"] { background: ${t.heatmapLevel3}; }
      .heatmap-day[data-intensity="4"] { background: ${t.ferniColor}; }

      /* Timeline */
      .your-year-timeline {
        position: relative;
        padding-left: var(--space-6, 24px);
      }

      .your-year-timeline::before {
        content: '';
        position: absolute;
        left: 6px;
        top: 8px;
        bottom: 8px;
        width: 2px;
        background: ${t.borderDefault};
        border-radius: 1px;
      }

      .timeline-item {
        position: relative;
        margin-bottom: var(--space-4, 16px);
      }

      .timeline-item:last-child {
        margin-bottom: 0;
      }

      .timeline-dot {
        position: absolute;
        left: calc(-24px + 2px);
        top: 4px;
        width: 10px;
        height: 10px;
        border-radius: var(--radius-full, 9999px);
        background: ${t.ferniColor};
        box-shadow: ${t.timelineDotShadow};
      }

      .timeline-date {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: ${t.fs11};
        color: ${t.textMuted};
        margin-bottom: var(--space-1, 4px);
      }

      .timeline-emotion {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-weight: var(--font-semibold, 600);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.textPrimary};
        text-transform: capitalize;
      }

      .timeline-context {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.textSecondary};
        margin-top: var(--space-1, 4px);
      }`;
}

function teamDreamsMediaStyles(t: YourYearCssTokens): string {
  return `

      /* Team: Luxo-style avatars with gradients and presence rings */
      .your-year-team {
        display: flex;
        gap: var(--space-6, 24px);
        flex-wrap: wrap;
        justify-content: flex-start;
      }

      .team-member {
        text-align: center;
        min-width: 80px;
      }

      /* Luxo-style avatar with gradient and presence ring */
      .team-avatar {
        position: relative;
        width: 56px;
        height: 56px;
        margin: 0 auto var(--space-2, 8px);
      }

      .team-avatar-orb {
        width: 100%;
        height: 100%;
        border-radius: var(--radius-full, 9999px);
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.25rem);
        font-weight: var(--font-semibold, 600);
        position: relative;
        overflow: hidden;
      }

      /* Presence ring per brand spec */
      .team-avatar::before {
        content: '';
        position: absolute;
        inset: -3px;
        border-radius: var(--radius-full, 9999px);
        border: 1.5px solid currentColor;
        opacity: 0.3;
      }

      .team-name {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-weight: var(--font-semibold, 600);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.textPrimary};
        margin-bottom: var(--space-1, 4px);
      }

      .your-year-team-empty {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.textMuted};
        margin: 0;
      }

      /* Dreams */
      .your-year-dreams {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .dream-item {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        padding: var(--space-4, 16px);
        background: ${t.bgElevated};
        border: 1px solid ${t.borderSubtle};
        border-radius: var(--radius-lg, 12px);
        transition: border-color ${t.durFast} var(--ease-out);
      }

      .dream-item:hover {
        border-color: ${t.borderDefault};
      }

      .dream-item.achieved {
        background: ${t.dreamAchievedBg};
        border-color: ${t.dreamAchievedBorder};
      }

      .dream-icon {
        width: 24px;
        height: 24px;
        color: var(--color-ferni-on-surface);
        flex-shrink: 0;
      }

      .dream-icon svg {
        display: block;
        width: 100%;
        height: 100%;
      }

      .dream-content {
        flex: 1;
        min-width: 0;
      }

      .dream-text {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-weight: var(--font-medium, 500);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.textPrimary};
      }

      .dream-meta {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.textMuted};
        margin-top: var(--space-1, 4px);
      }

      /* Reduced Motion */
      @media (prefers-reduced-motion: reduce) {
        .your-year-overlay,
        .your-year-modal,
        .heatmap-day,
        .dream-item {
          transition: none;
        }

        .your-year-modal {
          transform: none;
        }
      }
    `;
}

export function getYourYearSectionStyles(tokens: YourYearCssTokens): string {
  return heatmapAndTimelineStyles(tokens) + teamDreamsMediaStyles(tokens);
}
