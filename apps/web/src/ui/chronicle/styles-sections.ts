/**
 * Chronicle Actions, Insights & Memories Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/chronicle/styles-sections
 */

import type { ChronicleCssTokens } from './types.js';

function part1(t: ChronicleCssTokens): string {
  return `  
  .chronicle-action-icon {
    position: relative;
    width: 48px;
    height: 48px;
    border-radius: var(--radius-lg, 12px);
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: var(--space-3, 12px);
    background: linear-gradient(135deg, 
      ${t.cAccent}, 
      ${t.cFerni}
    );
    color: white;
  }
  
  .chronicle-action-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs11};
    font-weight: 600;
    color: ${t.cTextPrimary};
    margin: 0 0 var(--space-1, 4px);
    position: relative;
  }
  
  .chronicle-action-description {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs085};
    color: ${t.cTextSecondary};
    line-height: 1.5;
    margin: 0;
    position: relative;
  }
  
  /* ========================================================================
     INSIGHTS SECTION
     ======================================================================== */
  
  .chronicle-section {
    margin-bottom: var(--space-6, 24px);
  }
  
  .chronicle-section-header {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    margin-bottom: var(--space-4, 16px);
  }
  
  .chronicle-section-icon {
    color: ${t.cAccent};
  }
  
  .chronicle-section-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs09};
    font-weight: 600;
    color: ${t.cTextPrimary};
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0;
  }
  
  .chronicle-insights-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: var(--space-3, 12px);
  }
  
  .chronicle-insight-card {
    padding: var(--space-4, 16px);
    background: ${t.cSubtle02};
    border-radius: var(--radius-lg, 12px);
    border: 1px solid ${t.cBorderSubtle04};
  }
  
  .chronicle-insight-card.full-width {
    grid-column: span 2;
  }
  
  .chronicle-insight-icon {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-md, 8px);
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: var(--space-2, 8px);
    background: ${t.cAccent10};
    color: ${t.cAccent};
  }
  
  .chronicle-insight-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs095};
    font-weight: 600;
    color: ${t.cTextPrimary};
    margin: 0 0 var(--space-1, 4px);
  }
  
  .chronicle-insight-description {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs08};
    color: ${t.cTextSecondary};`;
}

function part2(t: ChronicleCssTokens): string {
  return `    line-height: 1.5;
    margin: 0;
  }
  
  /* ========================================================================
     MEMORIES SECTION
     ======================================================================== */
  
  .chronicle-memory-card {
    padding: var(--space-5, 20px);
    background: linear-gradient(135deg, 
      ${t.cAccent08},
      ${t.cSubtle02}
    );
    border-radius: var(--radius-xl, 16px);
    border-left: 3px solid ${t.cAccent};
    position: relative;
  }
  
  .chronicle-memory-quote {
    position: absolute;
    top: var(--space-4, 16px);
    right: var(--space-4, 16px);
    color: ${t.cAccent};
    opacity: 0.3;
  }
  
  .chronicle-memory-content {
    font-family: var(--font-narrative, 'EB Garamond', Georgia, serif);
    font-size: ${t.fs11};
    font-style: italic;
    color: ${t.cTextPrimary};
    line-height: 1.6;
    margin: 0 0 var(--space-3, 12px);
  }
  
  .chronicle-memory-date {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs075};
    color: ${t.cTextMuted};
  }
  
  /* ========================================================================
     CAPTURE PANEL (Text Entry)
     ======================================================================== */
  
  .chronicle-capture-panel {
    position: absolute;
    inset: 0;
    background: ${t.cBgElevated};
    display: flex;
    flex-direction: column;
    transform: translateX(100%); visibility: hidden; /* closed panels leave the tab order */
    transition: transform ${t.d04} ${t.eSpring}, visibility ${t.d0} linear ${t.d04};
    z-index: 1;
  }
  
  .chronicle-capture-panel.active {
    transform: translateX(0); visibility: visible; transition-delay: ${t.d0};
  }
  
  .chronicle-capture-header {
    padding: var(--space-4, 16px) var(--space-6, 24px);
    border-bottom: 1px solid ${t.cBorder06};
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
  }
  
  .chronicle-back-btn {
    width: 40px;
    height: 40px;
    border: none;
    background: transparent;
    cursor: pointer;
    border-radius: var(--radius-full, 9999px);
    display: flex;
    align-items: center;
    justify-content: center;
    color: ${t.cTextMuted};
    transition: all ${t.d02} ease;
  }
  
  .chronicle-back-btn:hover,
  .chronicle-back-btn:focus-visible {
    background: ${t.cSubtle04};
    color: ${t.cTextPrimary};
  }
  
  .chronicle-capture-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs11};
    font-weight: 600;
    color: ${t.cTextPrimary};
    margin: 0;
  }
  
  .chronicle-capture-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: var(--space-6, 24px);
  }
  
  .chronicle-capture-prompt {`;
}

export function getChronicleSectionStyles(t: ChronicleCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
