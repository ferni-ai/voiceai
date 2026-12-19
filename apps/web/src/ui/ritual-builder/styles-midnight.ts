/**
 * Ritual Builder Midnight Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ritual-builder/styles-midnight
 */

import type { RitualCssTokens } from './types.js';

function part1(t: RitualCssTokens): string {
  return `
      /* Outcome Preview */
      .ritual-builder__outcome-preview {
        display: flex;
        align-items: flex-start;
        gap: var(--ma-pause);
        padding: var(--ma-pause);
        background: linear-gradient(
          135deg,
          ${t.c14},
          var(--color-background-secondary)
        );
        border-radius: var(--radius-lg);
        border: 1px solid ${t.c15};
      }

      .ritual-builder__outcome-icon {
        width: 36px;
        height: 36px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, ${t.c5}, ${t.c16});
        border-radius: var(--radius-md);
        color: white;
      }

      .ritual-builder__outcome-content {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .ritual-builder__outcome-label {
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-semibold, 600);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${t.c5};
      }

      .ritual-builder__outcome-text {
        font-size: var(--text-sm);
        color: var(--color-text-primary);
        line-height: 1.4;
      }

      /* Maya's Guidance */
      .ritual-builder__maya-guidance {
        display: flex;
        align-items: flex-start;
        gap: var(--ma-breath);
        padding: var(--ma-pause);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
        border-left: 3px solid ${t.c1};
      }

      .ritual-builder__maya-mini {
        width: 24px;
        height: 24px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${t.c1};
        border-radius: var(--radius-full);
        color: white;
      }

      .ritual-builder__maya-note {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed);
        margin: 0;
        font-style: italic;
      }

      /* Actions */
      .ritual-builder__actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--ma-pause);
        padding: var(--ma-pause) var(--ma-silence);
        border-top: 1px solid var(--color-border-subtle);
      }

      /* ========================================
         DARK THEME (Cedar Night)
         ======================================== */
      [data-theme="midnight"] .ritual-builder {
        background: var(--color-background-overlay);
      }

      [data-theme="midnight"] .ritual-builder__wrapper {
        background: var(--color-background-elevated);
        border-color: var(--color-border-medium);
      }

      [data-theme="midnight"] .ritual-builder__header h2,
      [data-theme="midnight"] .ritual-builder__template-name,
      [data-theme="midnight"] .ritual-builder__field label,
      [data-theme="midnight"] .ritual-builder__preview-card h3 {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .ritual-builder__intro,
      [data-theme="midnight"] .ritual-builder__preview-card p {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .ritual-builder__template-card,
      [data-theme="midnight"] .ritual-builder__preview-card,
      [data-theme="midnight"] .ritual-builder__habit-loop,
      [data-theme="midnight"] .ritual-builder__maya-guidance {
        background: var(--color-background-secondary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .ritual-builder__template-card:hover {
        background: var(--color-background-tertiary);
      }`;
}

function part2(t: RitualCssTokens): string {
  return `
      [data-theme="midnight"] .ritual-builder__outcome-preview {
        background: linear-gradient(
          135deg,
          ${t.c13},
          var(--color-background-tertiary)
        );
      }

      [data-theme="midnight"] .ritual-builder__loop-badge--cue {
        background: ${t.c17};
      }

      [data-theme="midnight"] .ritual-builder__loop-badge--routine {
        background: ${t.c18};
      }

      [data-theme="midnight"] .ritual-builder__loop-badge--reward {
        background: ${t.c19};
      }

      [data-theme="midnight"] .ritual-builder__maya-intro {
        background: linear-gradient(
          135deg,
          ${t.c12},
          var(--color-background-tertiary)
        );
      }

      [data-theme="midnight"] .ritual-builder__keystone-badge {
        background: linear-gradient(135deg, ${t.c18}, ${t.c20});
      }

      [data-theme="midnight"] .ritual-builder__bth-footer {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .ritual-builder__time-btn {
        background: var(--color-background-secondary);
        border-color: var(--color-border-subtle);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .ritual-builder__time-btn:hover {
        background: var(--color-background-tertiary);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .ritual-builder__preview-tag {
        background: var(--color-background-tertiary);
        color: var(--color-text-muted);
      }

      /* ========================================
         REDUCED MOTION
         ======================================== */
      @media (prefers-reduced-motion: reduce) {
        .ritual-builder {
          transition: opacity var(--duration-fast) linear;
        }

        .ritual-builder__template {
          opacity: 1;
        }

        .ritual-builder__template:hover {
          transform: none;
        }

        .ritual-builder__input--error {
          animation: none;
        }
      }
    `;
}

export function getRitualMidnightStyles(t: RitualCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
