/**
 * Conversation Memory Modal, Header, Stats & Tabs Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module conversation-memory/styles-modal
 */

import type { MemoryCssTokens } from './types.js';

function part1(t: MemoryCssTokens): string {
  return `
  .memory-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-tooltip);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity ${t.durNormal} ease-out;
  }
  
  .memory-modal-overlay.visible {
    opacity: 1;
    pointer-events: auto;
  }
  
  .memory-modal-backdrop {
    position: absolute;
    inset: 0;
    background: ${t.backdrop};
  }

  .memory-modal {
    position: relative;
    width: 95%;
    max-width: clamp(448px, 90vw, 640px);
    max-height: 90vh;
    /* Solid modal styling */
    background: ${t.bgElevated};
    border: 1px solid ${t.borderSubtle};
    border-radius: var(--radius-xl, 20px);
    box-shadow: var(--shadow-2xl, 0 25px 50px -12px ${t.shadowDark});
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transform: scale(0.95);
    transition: transform ${t.durSlow} var(--ease-spring);
  }
  
  .memory-modal-overlay.visible .memory-modal {
    transform: scale(1);
  }
  
  .memory-modal__header {
    padding: var(--space-6, 24px) var(--space-6, 24px) var(--space-4, 16px);
    border-bottom: 1px solid ${t.borderSubtle};
    flex-shrink: 0;
  }
  
  .memory-modal__eyebrow {
    font-size: ${t.fs11};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: ${t.peter};
    margin-bottom: var(--space-1, 4px);
  }
  
  .memory-modal__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs24};
    font-weight: 700;
    color: ${t.textPrimary};
    margin: 0;
  }
  
  .memory-modal__subtitle {
    font-size: ${t.fs14};
    color: ${t.textSecondary};
    margin-top: var(--space-1, 4px);
  }
  
  .memory-modal__close {
    position: absolute;
    top: var(--space-4, 16px);
    inset-inline-end: var(--space-4, 16px);
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: none;
    background: ${t.bgSubtle05};
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: ${t.textSecondary};
    transition: all ${t.durFast} ease;
  }
  
  .memory-modal__close:hover {
    background: ${t.bgHover10};
    color: ${t.textPrimary};
  }
  
`;
}

function part2(t: MemoryCssTokens): string {
  return `  /* Stats Bar */
  .memory-stats {
    display: flex;
    gap: var(--space-4, 16px);
    padding: var(--space-4, 16px) var(--space-6, 24px);
    background: ${t.bgSubtle03};
    border-bottom: 1px solid ${t.borderSubtle};
    flex-shrink: 0;
  }
  
  .memory-stat {
    flex: 1;
    text-align: center;
  }
  
  .memory-stat__value {
    font-size: ${t.fs24};
    font-weight: 700;
    color: ${t.textPrimary};
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
  }
  
  .memory-stat__label {
    font-size: ${t.fs12};
    color: ${t.textSecondary};
    margin-top: 2px;
  }
  
  /* Search */
  .memory-search {
    padding: var(--space-3, 12px) var(--space-6, 24px);
    border-bottom: 1px solid ${t.borderSubtle};
    flex-shrink: 0;
  }
  
  .memory-search__input {
    width: 100%;
    padding: var(--space-3, 12px) var(--space-4, 16px);
    padding-left: 40px;
    border: 1px solid ${t.borderSubtle15};
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fs15};
    background: ${t.bgElevated};
    color: ${t.textPrimary};
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%2370605a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='11' cy='11' r='8'/%3E%3Cline x1='21' y1='21' x2='16.65' y2='16.65'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: 14px center;
  }
  
  .memory-search__input:focus {
    outline: none;
    border-color: ${t.peter};
    box-shadow: ${t.searchFocusShadow};
  }
  
  .memory-search__input::placeholder {
    color: ${t.textMuted};
  }
  
  /* Tabs */
  .memory-tabs {
    display: flex;
    padding: 0 var(--space-6, 24px);
    gap: var(--space-1, 4px);
    border-bottom: 1px solid ${t.borderSubtle};
    flex-shrink: 0;
  }
  
  .memory-tab {
    padding: var(--space-3, 12px) var(--space-4, 16px);
    background: none;
    border: none;
    font-size: ${t.fs14};
    font-weight: 500;
    color: ${t.textSecondary};
    cursor: pointer;
    position: relative;
    transition: color ${t.durFast} ease;
  }
  
  .memory-tab:hover {
    color: ${t.textPrimary};
  }
  
  .memory-tab.active {
    color: ${t.peter};
  }
  
  .memory-tab.active::after {
    content: '';
    position: absolute;
    bottom: -1px;
    left: 0;
    right: 0;
    height: 2px;
    background: ${t.peter};
    border-radius: 2px 2px 0 0;
  }
  
  /* Content */
  .memory-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-4, 16px) var(--space-6, 24px);
  }
  
`;
}

export function getMemoryModalStyles(t: MemoryCssTokens): string {
  return part1(t) + part2(t);
}
