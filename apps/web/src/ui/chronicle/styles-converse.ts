/**
 * Chronicle Converse, Empty, Loading & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/chronicle/styles-converse
 */

import type { ChronicleCssTokens } from './types.js';

function part1(t: ChronicleCssTokens): string {
  return `    background: var(--color-background-subtle, ${t.cSubtle04});
    color: var(--color-text-muted, ${t.cTextMuted});
  }
  
  .thinking-dots {
    display: flex;
    gap: 4px;
    padding: var(--space-1, 4px) 0;
  }
  
  .thinking-dots span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    animation: thinkingDot ${t.d14} infinite ease-in-out;
  }
  
  .thinking-dots span:nth-child(1) { animation-delay: ${t.d0}; }
  .thinking-dots span:nth-child(2) { animation-delay: ${t.d02}; }
  .thinking-dots span:nth-child(3) { animation-delay: ${t.d04}; }
  
  @keyframes thinkingDot {
    0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
    40% { transform: scale(1); opacity: 1; }
  }
  
  .chronicle-converse-footer {
    padding: var(--space-4, 16px);
    border-top: 1px solid var(--color-border-subtle, ${t.cBorder06});
  }
  
  .chronicle-chat-input-row {
    display: flex;
    gap: var(--space-2, 8px);
    align-items: flex-end;
  }
  
  .chronicle-chat-input {
    flex: 1;
    padding: var(--space-3, 12px) var(--space-4, 16px);
    border: 2px solid var(--color-border-subtle, ${t.cBorder08});
    border-radius: var(--radius-xl, 16px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs095};
    color: var(--color-text-primary, ${t.cTextPrimary});
    background: var(--color-background-elevated, ${t.cBgElevated});
    resize: none;
    min-height: 48px;
    max-height: 120px;
    transition: border-color ${t.d02} ease;
  }
  
  .chronicle-chat-input:focus {
    outline: none;
    border-color: var(--color-accent, ${t.cAccent});
  }
  
  .chronicle-chat-send {
    width: 48px;
    height: 48px;
    border: none;
    background: var(--color-accent, ${t.cAccent});
    color: var(--color-text-on-accent);
    border-radius: var(--radius-full, 9999px);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all ${t.d02} ease;
    flex-shrink: 0;
  }
  
  .chronicle-chat-send:hover,
  .chronicle-chat-send:focus-visible {
    background: var(--persona-ferni, ${t.cFerni});
    transform: scale(1.05);
  }
  
  .chronicle-chat-send:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }
  
  .chronicle-chat-hint {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs07};
    color: var(--color-text-muted, ${t.cTextMuted});
    text-align: center;
    margin-top: var(--space-2, 8px);
  }
  
  /* ========================================================================
     EMPTY STATE
     ======================================================================== */
  
  .chronicle-empty {
    text-align: center;
    padding: var(--space-8, 32px);`;
}

function part2(t: ChronicleCssTokens): string {
  return `  }
  
  .chronicle-empty-icon {
    width: 64px;
    height: 64px;
    margin: 0 auto var(--space-4, 16px);
    border-radius: var(--radius-xl, 16px);
    background: var(--color-accent-subtle, ${t.cAccent10});
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-accent, ${t.cAccent});
  }
  
  .chronicle-empty-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs125};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0 0 var(--space-2, 8px);
  }
  
  .chronicle-empty-description {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs095};
    color: var(--color-text-secondary, ${t.cTextSecondary});
    line-height: 1.6;
    max-width: 320px;
    margin: 0 auto;
  }
  
  /* ========================================================================
     LOADING
     ======================================================================== */
  
  .chronicle-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-12, 48px);
    gap: var(--space-3, 12px);
  }
  
  .chronicle-loading-spinner {
    width: 32px;
    height: 32px;
    border: 2px solid var(--color-border-subtle, ${t.cBorder10});
    border-top-color: var(--color-accent, ${t.cAccent});
    border-radius: 50%;
    animation: spin ${t.d08} linear infinite;
  }
  
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
  
  /* ========================================================================
     RESPONSIVE
     ======================================================================== */
  
  @media (max-width: 640px) {
    .chronicle-container {
      width: 100vw;
      height: 100vh;
      max-height: 100vh;
      border-radius: 0;
    }
    
    .chronicle-actions {
      grid-template-columns: 1fr;
    }
    
    .chronicle-insights-grid {
      grid-template-columns: 1fr;
    }
    
    .chronicle-insight-card.full-width {
      grid-column: span 1;
    }
    
    .chronicle-stats {
      flex-direction: column;
    }
  }
  
  /* ========================================================================
     REDUCED MOTION
     ======================================================================== */
  
  @media (prefers-reduced-motion: reduce) {
    .chronicle-overlay,
    .chronicle-container,
    .chronicle-capture-panel,
    .chronicle-converse-panel,
    .chronicle-action-card,
    .thinking-dots span {
      animation: none;
      transition: none;
    }
  }
`;
}

export function getChronicleConverseStyles(t: ChronicleCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
