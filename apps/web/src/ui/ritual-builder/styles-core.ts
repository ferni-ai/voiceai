/**
 * Ritual Builder Core & Template Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ritual-builder/styles-core
 */

import type { RitualCssTokens } from './types.js';

function part1(t: RitualCssTokens): string {
  return `
      /* ========================================
         RITUAL BUILDER
         Design system compliant modal
         Uses shared button/input styles from engagement-components
         ======================================== */

      .ritual-builder {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-rest);
        background: ${t.c6};
        opacity: 0;
        visibility: hidden;
        transition: 
          opacity var(--duration-slow) var(--ease-standard), 
          visibility var(--duration-slow);
      }

      .ritual-builder--visible {
        opacity: 1;
        visibility: visible;
      }

      .ritual-builder__wrapper {
        width: 100%;
        max-width: clamp(294px, 90vw, 420px);
        max-height: 90vh;
        overflow-y: auto;
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-xl);
        box-shadow: var(--shadow-2xl);
      }

      /* Header */
      .ritual-builder__header {
        display: flex;
        align-items: center;
        gap: var(--ma-pause);
        padding: var(--ma-rest) var(--ma-silence);
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .ritual-builder__header h2 {
        flex: 1;
        font-family: var(--font-display);
        font-size: var(--text-lg);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
        letter-spacing: var(--tracking-tight);
      }

      /* Intro text */
      .ritual-builder__intro {
        padding: var(--ma-pause) var(--ma-silence);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0;
        line-height: var(--leading-relaxed);
      }

      /* ========================================
         MAYA'S INTRO - Coaching Voice
         ======================================== */

      .ritual-builder__maya-intro {
        display: flex;
        gap: var(--ma-pause);
        padding: var(--ma-pause) var(--ma-silence);
        background: linear-gradient(
          135deg,
          ${t.c7},
          var(--color-background-secondary)
        );
        border-radius: var(--radius-lg);
        margin: var(--ma-pause) var(--ma-silence);
      }

      .ritual-builder__maya-avatar {
        width: 36px;
        height: 36px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, ${t.c1}, ${t.c8});
        border-radius: var(--radius-full);
        color: white;
      }

      .ritual-builder__maya-message {
        flex: 1;
      }

      .ritual-builder__maya-text {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed);
        margin: 0;
      }

      .ritual-builder__maya-text em {
        color: ${t.c1};
        font-style: normal;
        font-weight: var(--font-weight-medium, 500);
      }

      /* ========================================
         TEMPLATE CARDS - Rich Behavioral Science Context
         ======================================== */

      .ritual-builder__templates-list {
        display: flex;
        flex-direction: column;
        gap: var(--ma-pause);
        padding: 0 var(--ma-silence) var(--ma-pause);
      }`;
}

function part2(t: RitualCssTokens): string {
  return `
      .ritual-builder__template-card {
        display: flex;
        flex-direction: column;
        gap: var(--ma-breath);
        padding: var(--ma-rest);
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-lg);
        cursor: pointer;
        text-align: left;
        transition: 
          background var(--duration-fast) var(--ease-gentle),
          transform var(--duration-fast) var(--ease-spring),
          border-color var(--duration-fast) var(--ease-gentle),
          box-shadow var(--duration-fast) var(--ease-gentle);
      }

      .ritual-builder__template-card:hover {
        background: var(--color-background-tertiary);
        border-color: ${t.c1};
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
      }

      .ritual-builder__template-card:active {
        transform: scale(0.99);
      }

      .ritual-builder__template-header {
        display: flex;
        align-items: flex-start;
        gap: var(--ma-pause);
      }

      .ritual-builder__template-icon {
        width: 40px;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${t.c2};
        border-radius: var(--radius-md);
        color: ${t.c1};
        flex-shrink: 0;
      }

      .ritual-builder__template-icon svg {
        width: 22px;
        height: 22px;
      }

      .ritual-builder__template-title-row {
        flex: 1;
        display: flex;
        align-items: center;
        gap: var(--ma-breath);
        flex-wrap: wrap;
      }

      .ritual-builder__template-name {
        font-family: var(--font-display);
        font-size: var(--text-base);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
      }

      .ritual-builder__keystone-badge {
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

      .ritual-builder__keystone-badge svg {
        fill: currentColor;
        stroke: none;
      }

      .ritual-builder__template-desc {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed);
        margin: 0;
      }

      /* Tiny Hint */
      .ritual-builder__tiny-hint {
        display: flex;
        align-items: baseline;
        gap: var(--ma-breath);
        margin-top: var(--ma-breath);
      }

      .ritual-builder__tiny-label {
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-semibold, 600);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${t.c1};
        flex-shrink: 0;
      }

      .ritual-builder__tiny-text {
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
      }

      .ritual-builder__template-meta {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        padding-top: var(--ma-breath);
        border-top: 1px solid var(--color-border-subtle);
        margin-top: var(--ma-breath);
      }`;
}

export function getRitualCoreStyles(t: RitualCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
