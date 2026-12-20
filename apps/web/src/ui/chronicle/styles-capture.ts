/**
 * Chronicle Capture Panel Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/chronicle/styles-capture
 */

import type { ChronicleCssTokens } from './types.js';

function part1(t: ChronicleCssTokens): string {
  return `    font-family: var(--font-narrative, 'EB Garamond', Georgia, serif);
    font-size: ${t.fs125};
    font-style: italic;
    color: var(--color-text-secondary, ${t.cTextSecondary});
    text-align: center;
    margin-bottom: var(--space-5, 20px);
    padding: var(--space-4, 16px);
    background: var(--color-accent-subtle, ${t.cAccent05});
    border-radius: var(--radius-lg, 12px);
  }
  
  .chronicle-capture-textarea {
    flex: 1;
    width: 100%;
    min-height: 200px;
    padding: var(--space-4, 16px);
    border: 2px solid var(--color-border-subtle, ${t.cBorder08});
    border-radius: var(--radius-lg, 12px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs1};
    line-height: 1.7;
    color: var(--color-text-primary, ${t.cTextPrimary});
    background: var(--color-background-elevated, ${t.cBgElevated});
    resize: none;
    transition: border-color ${t.d02} ease, box-shadow ${t.d02} ease;
  }
  
  .chronicle-capture-textarea:focus {
    outline: none;
    border-color: var(--color-accent, ${t.cAccent});
    box-shadow: var(--shadow-glow);
  }
  
  .chronicle-capture-textarea::placeholder {
    color: var(--color-text-muted, ${t.cTextMuted});
  }
  
  .chronicle-capture-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: var(--space-4, 16px) var(--space-6, 24px);
    border-top: 1px solid var(--color-border-subtle, ${t.cBorder06});
  }
  
  .chronicle-capture-options {
    display: flex;
    gap: var(--space-2, 8px);
  }
  
  .chronicle-voice-btn {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    padding: var(--space-2, 8px) var(--space-4, 16px);
    background: transparent;
    border: 1px solid var(--color-border-subtle, ${t.cBorder10});
    border-radius: var(--radius-full, 9999px);
    color: var(--color-text-muted, ${t.cTextMuted});
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs085};
    cursor: pointer;
    transition: all ${t.d02} ease;
  }
  
  .chronicle-voice-btn:hover,
  .chronicle-voice-btn:focus-visible {
    border-color: var(--color-accent, ${t.cAccent});
    color: var(--color-accent, ${t.cAccent});
  }
  
  .chronicle-save-btn {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    padding: var(--space-3, 12px) var(--space-5, 20px);
    background: linear-gradient(135deg, 
      var(--color-accent, ${t.cAccent}), 
      var(--persona-ferni, ${t.cFerni})
    );
    border: none;
    border-radius: var(--radius-full, 9999px);
    color: white;
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs095};
    font-weight: 500;
    cursor: pointer;
    transition: all ${t.d02} ease;
  }
  
  .chronicle-save-btn:hover,
  .chronicle-save-btn:focus-visible {
    transform: translateY(-2px);
    box-shadow: ${t.shSaveHover};
  }
  
  .chronicle-save-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }
  
  /* ========================================================================
     CONVERSE PANEL (Talk to Past Self)
     ======================================================================== */`;
}

function part2(t: ChronicleCssTokens): string {
  return `  
  .chronicle-converse-panel {
    position: absolute;
    inset: 0;
    background: var(--color-background-elevated, ${t.cBgElevated});
    display: flex;
    flex-direction: column;
    transform: translateX(100%); visibility: hidden; /* closed panels leave the tab order */
    transition: transform ${t.d04} ${t.eSpring}, visibility ${t.d0} linear ${t.d04};
    z-index: 1;
  }
  
  .chronicle-converse-panel.active {
    transform: translateX(0); visibility: visible; transition-delay: ${t.d0};
  }
  
  .chronicle-converse-header {
    padding: var(--space-4, 16px) var(--space-6, 24px);
    border-bottom: 1px solid var(--color-border-subtle, ${t.cBorder06});
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
  }
  
  .chronicle-converse-identity {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
  }
  
  .chronicle-converse-avatar {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: linear-gradient(135deg, 
      var(--color-accent, ${t.cAccent}), 
      var(--persona-ferni, ${t.cFerni})
    );
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
  }
  
  .chronicle-converse-info h3 {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs1};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0;
  }
  
  .chronicle-converse-info p {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs075};
    color: var(--color-text-muted, ${t.cTextMuted});
    margin: 2px 0 0;
  }
  
  .chronicle-converse-messages {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-4, 16px);
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }
  
  .chronicle-chat-message {
    max-width: 85%;
    padding: var(--space-3, 12px) var(--space-4, 16px);
    border-radius: var(--radius-lg, 12px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fs095};
    line-height: 1.5;
    animation: fadeInUp ${t.d03} ease;
  }
  
  @keyframes fadeInUp {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
  
  .chronicle-chat-message.past-self {
    align-self: flex-start;
    background: linear-gradient(135deg,
      var(--color-accent, ${t.cAccent}) 0%,
      var(--persona-ferni, ${t.cFerni}) 100%
    );
    color: white;
    border-bottom-left-radius: var(--radius-sm, 4px);
  }
  
  .chronicle-chat-message.user {
    align-self: flex-end;
    background: var(--color-background-subtle, ${t.cSubtle04});
    color: var(--color-text-primary, ${t.cTextPrimary});
    border-bottom-right-radius: var(--radius-sm, 4px);
  }
  
  .chronicle-chat-message.notice { align-self: center; }

  .chronicle-chat-message.thinking,
  .chronicle-chat-message.notice {`;
}

export function getChronicleCaptureStyles(t: ChronicleCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
