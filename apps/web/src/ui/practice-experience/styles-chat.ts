/**
 * Practice Experience Chat Styles
 *
 * Verbatim CSS extracted from practice-experience.ui.ts with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module practice-experience/styles-chat
 */

import type { PracticeCssTokens } from './types.js';

function part1(t: PracticeCssTokens): string {
  return `  /* Chat container */
  .practice-chat {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 300px;
  }

  .practice-chat-messages {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
    padding-right: var(--space-2);
  }

  .practice-chat-message {
    max-width: 85%;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg, 12px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsBody};
    line-height: 1.5;
    animation: fadeIn ${t.durMid} ease;
  }

  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .practice-chat-message.ferni {
    align-self: flex-start;
    background: linear-gradient(135deg, 
      ${t.accent} 0%, 
      ${t.personaFerni} 100%
    );
    color: white;
    border-bottom-left-radius: var(--radius-sm, 4px);
  }

  .practice-chat-message.user {
    align-self: flex-end;
    background: ${t.bgSubtle};
    color: ${t.textPrimary};
    border-bottom-right-radius: var(--radius-sm, 4px);
  }

  .practice-chat-message.thinking {
    background: ${t.bgSubtle};
    color: ${t.textMuted};
  }

  .thinking-dots {
    display: flex;
    gap: 4px;
    padding: var(--space-2) 0;
  }

  .thinking-dots span {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
`;
}

function part2(t: PracticeCssTokens): string {
  return `    animation: thinkingDot ${t.durDot} infinite ease-in-out;
  }

  .thinking-dots span:nth-child(1) { animation-delay: ${t.durZero}; }
  .thinking-dots span:nth-child(2) { animation-delay: ${t.durFast}; }
  .thinking-dots span:nth-child(3) { animation-delay: ${t.durSlow}; }

  @keyframes thinkingDot {
    0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
    40% { transform: scale(1); opacity: 1; }
  }

  /* Chat input */
  .practice-chat-input-container {
    display: flex;
    gap: var(--space-2);
    align-items: flex-end;
  }

  .practice-chat-input {
    flex: 1;
    padding: var(--space-3) var(--space-4);
    border: 2px solid ${t.borderSubtleMid};
    border-radius: var(--radius-xl, 16px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsInput};
    color: ${t.textPrimary};
    background: ${t.bgElevated};
    resize: none;
    min-height: 48px;
    max-height: 120px;
    transition: border-color ${t.durFast} ease;
  }

  .practice-chat-input:focus {
    outline: none;
    border-color: ${t.accent};
  }

  .practice-chat-send {
    width: 48px;
    height: 48px;
    border: none;
    background: ${t.accent};
    color: var(--color-text-on-accent);
    border-radius: var(--radius-full, 9999px);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all ${t.durFast} ease;
    flex-shrink: 0;
  }

  .practice-chat-send:hover {
    background: ${t.personaFerni};
    transform: scale(1.05);
  }

  .practice-chat-send:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }

`;
}

export function getPracticeChatStyles(t: PracticeCssTokens): string {
  return part1(t) + part2(t);
}
