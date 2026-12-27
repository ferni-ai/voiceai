/**
 * Ritual Builder Calendar & Preview Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ritual-builder/styles-preview
 */

import type { RitualCssTokens } from './types.js';

function part1(t: RitualCssTokens): string {
  return `
      .ritual-builder__suggestion-item--selected {
        background: var(--color-background-secondary);
        border-color: var(--persona-primary, var(--color-accent-primary));
        border-width: 2px;
      }

      .ritual-builder__suggestion-time {
        font-family: var(--font-display);
        font-weight: var(--font-weight-semibold, 600);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
      }

      .ritual-builder__suggestion-day {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        padding: 2px 6px;
        background: var(--color-background-tertiary);
        border-radius: var(--radius-sm);
      }

      .ritual-builder__suggestion-reason {
        flex: 1 0 100%;
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        margin-top: 2px;
      }

      .ritual-builder__reminder-options {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ma-breath);
      }

      .ritual-builder__reminder-option {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: var(--ma-breath) var(--ma-pause);
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-md);
        cursor: pointer;
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        transition: 
          background var(--duration-fast) var(--ease-gentle),
          border-color var(--duration-fast) var(--ease-gentle);
      }

      .ritual-builder__reminder-option:has(input:checked) {
        background: var(--color-background-tertiary);
        border-color: var(--persona-primary, var(--color-accent-primary));
        color: var(--color-text-primary);
      }

      .ritual-builder__reminder-option input {
        accent-color: var(--persona-primary, var(--color-accent-primary));
      }

      /* ========================================
         PREVIEW STEP - Rich Outcome Visualization
         ======================================== */

      .ritual-builder__preview {
        padding: var(--ma-rest) var(--ma-silence);
        display: flex;
        flex-direction: column;
        gap: var(--ma-pause);
      }

      .ritual-builder__preview-card {
        padding: var(--ma-rest);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
        border-left: 4px solid ${t.c1};
      }

      .ritual-builder__preview-card--calendar {
        border-color: ${t.c3};
      }

      .ritual-builder__preview-header {
        display: flex;
        align-items: center;
        gap: var(--ma-breath);
        margin-bottom: var(--ma-breath);
      }

      .ritual-builder__preview-header h3 {
        flex: 1;
        font-family: var(--font-display);
        font-size: var(--text-base);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .ritual-builder__preview-keystone {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 2px 8px;
        background: linear-gradient(135deg, ${t.c9}, ${t.c7});
        border-radius: var(--radius-full);
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-semibold, 600);
        color: ${t.c1};
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .ritual-builder__preview-desc {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0 0 var(--ma-pause) 0;
        line-height: var(--leading-relaxed);
      }`;
}

function part2(t: RitualCssTokens): string {
  return `
      .ritual-builder__preview-calendar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--ma-breath);
        margin-top: var(--ma-pause);
        padding-top: var(--ma-pause);
        border-top: 1px solid var(--color-border-subtle);
      }

      .ritual-builder__preview-calendar-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.c3};
        background: ${t.c10};
        padding: 4px var(--ma-breath);
        border-radius: var(--radius-full);
      }

      .ritual-builder__preview-calendar-badge svg {
        width: 12px;
        height: 12px;
      }

      .ritual-builder__preview-calendar-time,
      .ritual-builder__preview-calendar-reminder {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .ritual-builder__preview-meta {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ma-breath);
      }

      .ritual-builder__preview-tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        background: var(--color-background-tertiary);
        padding: 4px var(--ma-breath);
        border-radius: var(--radius-full);
      }

      .ritual-builder__preview-tag svg {
        width: 12px;
        height: 12px;
      }

      /* Habit Loop Visualization */
      .ritual-builder__habit-loop {
        padding: var(--ma-rest);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
        border: 1px solid var(--color-border-subtle);
      }

      .ritual-builder__habit-loop-title {
        display: flex;
        align-items: center;
        gap: var(--ma-breath);
        font-family: var(--font-display);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--ma-pause) 0;
      }

      .ritual-builder__habit-loop-title svg {
        color: ${t.c1};
      }

      .ritual-builder__loop-steps {
        display: flex;
        flex-direction: column;
        gap: var(--ma-breath);
      }

      .ritual-builder__loop-step {
        display: flex;
        align-items: flex-start;
        gap: var(--ma-breath);
      }

      .ritual-builder__loop-badge {
        flex-shrink: 0;
        padding: 2px 8px;
        border-radius: var(--radius-sm);
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-semibold, 600);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .ritual-builder__loop-badge--cue {
        background: ${t.c11};
        color: ${t.c4};
      }

      .ritual-builder__loop-badge--routine {
        background: ${t.c12};
        color: ${t.c1};
      }

      .ritual-builder__loop-badge--reward {
        background: ${t.c13};
        color: ${t.c5};
      }

      .ritual-builder__loop-text {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        line-height: 1.4;
      }

      .ritual-builder__loop-arrow {
        display: none; /* Use vertical layout on mobile */
        color: var(--color-text-dimmed);
      }`;
}

export function getRitualPreviewStyles(t: RitualCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
