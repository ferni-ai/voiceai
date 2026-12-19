/**
 * Conversation Memory List, Details & Topics Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module conversation-memory/styles-views
 */

import type { MemoryCssTokens } from './types.js';

function part1(t: MemoryCssTokens): string {
  return `  /* Conversation List */
  .memory-conversations {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }
  
  .memory-conversation {
    display: flex;
    gap: var(--space-3, 12px);
    padding: var(--space-4, 16px);
    background: ${t.bgSubtle03};
    border-radius: var(--radius-lg, 12px);
    border: 1px solid transparent;
    cursor: pointer;
    transition: all ${t.durFast} ease;
  }
  
  .memory-conversation:hover {
    background: ${t.bgHover06};
    border-color: ${t.borderSubtle};
  }
  
  .memory-conversation.selected {
    background: ${t.selectedBg};
    border-color: ${t.peter};
  }
  
  .memory-conversation__timeline {
    width: 40px;
    display: flex;
    flex-direction: column;
    align-items: center;
    flex-shrink: 0;
  }
  
  .memory-conversation__dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: ${t.peter};
    margin-bottom: var(--space-1, 4px);
  }
  
  .memory-conversation__line {
    flex: 1;
    width: 2px;
    background: ${t.borderSubtle};
    min-height: 20px;
  }
  
  .memory-conversation__content {
    flex: 1;
    min-width: 0;
  }
  
  .memory-conversation__date {
    font-size: ${t.fs12};
    font-weight: 500;
    color: ${t.textMuted};
    margin-bottom: var(--space-1, 4px);
  }
  
  .memory-conversation__summary {
    font-size: ${t.fs15};
    color: ${t.textPrimary};
    margin-bottom: var(--space-2, 8px);
    line-height: 1.4;
  }
  
  .memory-conversation__topics {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1, 4px);
  }
  
  .memory-topic-tag {
    display: inline-block;
    padding: 2px 8px;
    background: ${t.personaTint};
    color: ${t.peter};
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fs11};
    font-weight: 500;
  }
  
  .memory-conversation__meta {
    display: flex;
    gap: var(--space-3, 12px);
    font-size: ${t.fs12};
    color: ${t.textMuted};
    margin-top: var(--space-2, 8px);
  }
  
  .memory-conversation__verified {
    color: var(--color-ferni-on-surface);
  }
  
`;
}

function part2(t: MemoryCssTokens): string {
  return `  /* Remembered Details */
  .memory-details {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }
  
  .memory-detail {
    display: flex;
    gap: var(--space-3, 12px);
    padding: var(--space-3, 12px);
    background: ${t.bgSubtle03};
    border-radius: var(--radius-lg, 12px);
  }
  
  .memory-detail__icon {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: ${t.detailIconBg};
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--color-ferni-on-surface);
  }
  
  .memory-detail__content {
    flex: 1;
  }
  
  .memory-detail__text {
    font-size: ${t.fs15};
    color: ${t.textPrimary};
    line-height: 1.4;
  }
  
  .memory-detail__source {
    font-size: ${t.fs12};
    color: ${t.textMuted};
    margin-top: var(--space-1, 4px);
  }
  
  /* Topics View */
  .memory-topics-grid {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2, 8px);
  }
  
  .memory-topic-pill {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1, 4px);
    padding: var(--space-2, 8px) var(--space-3, 12px);
    background: ${t.bgSubtle05};
    border: 1px solid ${t.borderSubtle};
    border-radius: var(--radius-full, 9999px);
    cursor: pointer;
    transition: all ${t.durFast} ease;
    font-size: ${t.fs14};
    color: ${t.textPrimary};
  }
  
  .memory-topic-pill:hover {
    background: ${t.bgHover10};
    border-color: ${t.peter};
  }
  
  .memory-topic-pill__count {
    font-size: ${t.fs12};
    color: ${t.textMuted};
  }
  
  /* Empty State */
  .memory-empty {
    text-align: center;
    padding: var(--space-12, 48px) var(--space-4, 16px);
    color: ${t.textSecondary};
  }
  
  .memory-empty__icon {
    font-size: ${t.fs48};
    margin-bottom: var(--space-3, 12px);
    opacity: 0.5;
  }
  
  .memory-empty__text {
    font-size: ${t.fs15};
    max-width: min(280px, 100%);
    margin: 0 auto;
  }
  
  /* Loading */
  .memory-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-12, 48px);
  }
  
  .memory-spinner {
    width: 32px;
    height: 32px;
    border: 3px solid ${t.borderSubtle};
    border-top-color: ${t.peter};
    border-radius: 50%;
    animation: memory-spin ${t.durSpin} linear infinite;
  }
  
  @keyframes memory-spin {
    to { transform: rotate(360deg); }
  }
  
`;
}

export function getMemoryViewsStyles(t: MemoryCssTokens): string {
  return part1(t) + part2(t);
}
