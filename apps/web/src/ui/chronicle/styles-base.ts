/**
 * Chronicle Overlay, Header & Stats Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/chronicle/styles-base
 */

import type { ChronicleCssTokens } from './types.js';

function part1(t: ChronicleCssTokens): string {
  return `
  /* ========================================================================
     CHRONICLE OVERLAY
     ======================================================================== */
  
  .chronicle-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    visibility: hidden;
    transition: opacity ${t.d04} ease, visibility ${t.d04} ease;
  }
  
  .chronicle-overlay.open {
    opacity: 1;
    visibility: visible;
  }
  
  .chronicle-backdrop {
    position: absolute;
    inset: 0;
    background: var(--color-utility-backdrop, ${t.cBackdrop});
    backdrop-filter: blur(var(--glass-blur-heavy));
    -webkit-backdrop-filter: blur(var(--glass-blur-heavy));
  }
  
  .chronicle-container {
    position: relative;
    width: 95vw;
    max-width: 720px;
    max-height: 90vh;
    background: var(--color-background-elevated, ${t.cBgElevated});
    border-radius: var(--radius-2xl, 24px);
    box-shadow: var(--shadow-2xl);
    overflow: hidden;
    transform: scale(0.95) translateY(20px);
    transition: transform ${t.d04} ${t.eSpring};
    display: flex;
    flex-direction: column;
  }
  
  .chronicle-overlay.open .chronicle-container {
    transform: scale(1) translateY(0);
  }
  
  /* ========================================================================
     HEADER
     ======================================================================== */
  
  .chronicle-header {
    padding: var(--space-5, 20px) var(--space-6, 24px);
    border-bottom: 1px solid var(--color-border-subtle, ${t.cBorder06});
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
  }
  
  .chronicle-header-content {
    flex: 1;
  }
  
  .chronicle-eyebrow {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs07};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-accent, ${t.cAccent});
    margin-bottom: var(--space-1, 4px);
  }
  
  .chronicle-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs15};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0 0 var(--space-1, 4px);
  }
  
  .chronicle-subtitle {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs09};
    color: var(--color-text-secondary, ${t.cTextSecondary});
  }
  
  .chronicle-close {
    width: 44px;
    height: 44px;
    border: none;
    background: transparent;
    cursor: pointer;
    border-radius: var(--radius-full, 9999px);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-muted, ${t.cTextMuted});
    transition: all ${t.d02} ease;
  }
  
  .chronicle-close:hover,
  .chronicle-close:focus-visible {
    background: var(--color-background-subtle, ${t.cSubtle04});`;
}

function part2(t: ChronicleCssTokens): string {
  return `    color: var(--color-text-primary, ${t.cTextPrimary});
  }
  
  /* ========================================================================
     CONTENT
     ======================================================================== */
  
  .chronicle-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-6, 24px);
  }
  
  /* ========================================================================
     STATS ROW
     ======================================================================== */
  
  .chronicle-stats {
    display: flex;
    gap: var(--space-4, 16px);
    margin-bottom: var(--space-6, 24px);
  }
  
  .chronicle-stat {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
    padding: var(--space-4, 16px);
    background: var(--color-background-subtle, ${t.cSubtle02});
    border-radius: var(--radius-lg, 12px);
    border: 1px solid var(--color-border-subtle, ${t.cSubtle04});
  }
  
  .chronicle-stat-icon {
    width: 40px;
    height: 40px;
    border-radius: var(--radius-md, 8px);
    background: var(--color-accent-subtle, ${t.cAccent10});
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-accent, ${t.cAccent});
  }
  
  .chronicle-stat-value {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs15};
    font-weight: 700;
    color: var(--color-text-primary, ${t.cTextPrimary});
  }
  
  .chronicle-stat-label {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs075};
    color: var(--color-text-muted, ${t.cTextMuted});
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  
  /* ========================================================================
     ACTION CARDS
     ======================================================================== */
  
  .chronicle-actions {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: var(--space-4, 16px);
    margin-bottom: var(--space-6, 24px);
  }
  
  .chronicle-action-card {
    position: relative;
    padding: var(--space-5, 20px);
    background: var(--color-background-elevated, ${t.cBgElevated});
    border: 1px solid var(--color-border-subtle, ${t.cBorder08});
    border-radius: var(--radius-xl, 16px);
    cursor: pointer;
    transition: all ${t.d03} ease;
    overflow: hidden;
  }
  
  .chronicle-action-card::before {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(135deg, 
      var(--color-accent-subtle, ${t.cAccent05}), 
      transparent
    );
    opacity: 0;
    transition: opacity ${t.d03} ease;
  }
  
  .chronicle-action-card:hover::before,
  .chronicle-action-card:focus-visible::before {
    opacity: 1;
  }
  
  .chronicle-action-card:hover,
  .chronicle-action-card:focus-visible {
    border-color: var(--color-accent, ${t.cAccent});
    transform: translateY(-2px);
    box-shadow: var(--shadow-lg);
  }`;
}

export function getChronicleBaseStyles(t: ChronicleCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
