/**
 * Journey Memories, Dark Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module stage-celebration/styles-theme
 */

import type { StageCssTokens } from './types.js';

function part1(t: StageCssTokens): string {
  return `      padding: var(--space-1, 4px) var(--space-3, 12px);
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-xs, 12px);
      font-weight: var(--font-weight-medium, 500);
      color: ${t.c6};
      background: ${t.c7};
      border: 1px solid transparent;
      border-radius: var(--radius-full, 9999px);
      cursor: pointer;
      transition: transform ${t.d1} ease-out, opacity ${t.d1} ease-out;
    }
    
    .memory-filter:hover {
      background: ${t.c20};
      color: ${t.c5};
    }
    
    .memory-filter--active {
      background: ${t.c9};
      color: white;
      border-color: var(--color-accent-text);
    }
    
    .memory-filter--active:hover {
      background: ${t.c21};
      color: white;
    }
    
    /* Enhanced Memory Items */
    .memory-item {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3, 12px);
      padding: var(--space-3, 12px);
      background: ${t.c7};
      border-radius: var(--radius-md, 8px);
      margin-bottom: var(--space-2, 8px);
      animation: memoryFadeIn ${t.d4} ease-out forwards;
      opacity: 0;
      transform: translateY(8px);
    }
    
    @keyframes memoryFadeIn {
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
    
    .memory-item--stage-up {
      border-left: 3px solid ${t.c4};
      background: linear-gradient(90deg, var(--persona-tint), var(--color-background-secondary));
    }
    
    .memory-item--streak-milestone {
      border-left: 3px solid ${t.c22};
    }
    
    .memory-item--insight {
      border-left: 3px solid ${t.c23};
    }
    
    .memory-item--comeback {
      border-left: 3px solid ${t.c24};
    }
    
    .memory-item--first-conversation {
      border-left: 3px solid ${t.c9};
    }
    
    .memory-description {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-xs, 12px);
      color: ${t.c8};
      margin: var(--space-1, 4px) 0;
      line-height: var(--leading-relaxed, 1.6);
    }
    
    /* ========================================================================
       DARK THEME - Per tokens.css
       ======================================================================== */
    [data-theme="midnight"] .celebration-backdrop,
    [data-theme="midnight"] .journey-backdrop {
      background: var(--backdrop-heavy);
    }
    
    [data-theme="midnight"] .celebration-card,
    [data-theme="midnight"] .journey-card {
      background: ${t.c17};
    }
    
    [data-theme="midnight"] .celebration-title,
    [data-theme="midnight"] .journey-title,
    [data-theme="midnight"] .stage-name,
    [data-theme="midnight"] .progress-label,
    [data-theme="midnight"] .stat-value,
    [data-theme="midnight"] .memories-title,
    [data-theme="midnight"] .memory-title {
      color: ${t.c18};
    }
    
    [data-theme="midnight"] .celebration-message {
      color: ${t.c25};  /* WCAG AA: 5.05:1 */
    }
    
    [data-theme="midnight"] .celebration-stage-badge,
    [data-theme="midnight"] .stat-card,
    [data-theme="midnight"] .memory-item,
    [data-theme="midnight"] .stage-description,
    [data-theme="midnight"] .progress-bar {
      background: ${t.c16};
    }
    
    [data-theme="midnight"] .stat-card:hover,
    [data-theme="midnight"] .memory-item:hover {`;
}

function part2(t: StageCssTokens): string {
  return `      background: ${t.c26};
    }
    
    [data-theme="midnight"] .memory-icon-wrapper {
      background: ${t.c17};
    }
    
    [data-theme="midnight"] .journey-close {
      background: ${t.c16};
      color: ${t.c25};  /* WCAG AA: 5.05:1 */
    }
    
    [data-theme="midnight"] .journey-close:hover {
      background: ${t.c27};
      color: ${t.c18};
    }
    
    /* Eyebrows and labels - WCAG AA compliant in dark mode (4.5:1+ contrast) */
    [data-theme="midnight"] .journey-eyebrow,
    [data-theme="midnight"] .stage-label,
    [data-theme="midnight"] .stage-eyebrow,
    [data-theme="midnight"] .next-stage-label,
    [data-theme="midnight"] .progress-next,
    [data-theme="midnight"] .progress-requirement,
    [data-theme="midnight"] .stat-label,
    [data-theme="midnight"] .memories-empty,
    [data-theme="midnight"] .memory-date {
      color: ${t.c28};  /* WCAG AA: 4.65:1 */
    }
    
    [data-theme="midnight"] .stage-description {
      background: ${t.c16};
      border-left-color: var(--color-accent-primary);
      color: ${t.c25};  /* WCAG AA: 5.05:1 */
    }
    
    [data-theme="midnight"] .stage-tagline {
      color: ${t.c25};  /* WCAG AA: 5.05:1 */
    }
    
    /* Dark Theme - Memory Filters */
    [data-theme="midnight"] .memory-filter {
      background: ${t.c26};
      color: ${t.c25};
    }
    
    [data-theme="midnight"] .memory-filter:hover {
      background: ${t.c16};
      color: ${t.c18};
    }
    
    [data-theme="midnight"] .memory-filter--active {
      background: ${t.c29};
      color: white;
    }
    
    /* Dark Theme - Memory Items */
    [data-theme="midnight"] .memory-item {
      background: ${t.c16};
    }
    
    [data-theme="midnight"] .memory-item--stage-up {
      background: linear-gradient(90deg, var(--persona-tint), var(--color-background-secondary));
    }
    
    [data-theme="midnight"] .memory-description {
      color: ${t.c28};
    }
    
    /* ========================================================================
       REDUCED MOTION - Per Brand Guidelines Section 9.5
       ======================================================================== */
    @media (prefers-reduced-motion: reduce) {
      .relationship-celebration,
      .celebration-card,
      .journey-panel,
      .journey-card,
      .progress-fill,
      .celebration-dismiss,
      .journey-close,
      .stat-card,
      .memory-item {
        transition: none ${t.i1};
      }
      
      .relationship-celebration.visible .celebration-card,
      .journey-panel.visible .journey-card {
        transform: none;
      }
    }
    
    /* ========================================================================
       RESPONSIVE - Mobile-first adjustments
       ======================================================================== */
    @media (max-width: 480px) {
      .celebration-card,
      .journey-card {
        margin: var(--space-4, 16px);
        max-height: calc(100vh - var(--space-8, 32px));
      }
      
      .celebration-icon {
        width: 56px;
        height: 56px;
      }
      
      .celebration-icon svg {
        width: 24px;
        height: 24px;
      }
      
      .stats-grid {
        grid-template-columns: repeat(3, 1fr);
        gap: var(--space-2, 8px);
      }`;
}

function part3(): string {
  return `      
      .stat-card {
        padding: var(--space-3, 12px) var(--space-2, 8px);
      }
      
      .stat-value {
        font-size: var(--text-lg, 18px);
      }
    }
  `;
}

export function getJourneyThemeStyles(t: StageCssTokens): string {
  return `${part1(t)}\n${part2(t)}\n${part3()}`;
}
