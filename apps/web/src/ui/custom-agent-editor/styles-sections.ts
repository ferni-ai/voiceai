/**
 * Custom Agent Editor Voice, Memory, Footer & Responsive Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module custom-agent-editor/styles-sections
 */

import { DURATION } from '../../config/animation-constants.js';
import type { EditorCssTokens } from './types.js';

function part1(t: EditorCssTokens): string {
  return `      border-radius: var(--radius-md, 8px);
      cursor: pointer;
      text-align: left;
      transition: all ${DURATION.FAST}ms;
    }
    
    .editor-voice-card:hover {
      background: var(--color-bg-tertiary);
    }
    
    .editor-voice-card--selected {
      border-color: var(--color-accent);
    }
    
    .voice-avatar {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: var(--color-bg-tertiary);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-muted);
    }
    
    .voice-info {
      display: flex;
      flex-direction: column;
    }
    
    .voice-name {
      font-size: ${t.f8};
      color: var(--color-text-primary);
    }
    
    .voice-desc {
      font-size: ${t.f7};
      color: var(--color-text-muted);
    }
    
    /* Memories */
    .editor-add-btn {
      display: flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-xs, 8px) var(--space-sm, 12px);
      background: var(--color-accent);
      border: none;
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-on-accent);
      font-size: ${t.f3};
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }
    
    .editor-add-btn:hover {
      filter: brightness(1.1);
    }
    
    .editor-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--space-xl, 32px);
      color: var(--color-text-muted);
      text-align: center;
    }
    
    .editor-empty-hint {
      font-size: ${t.f3};
      color: var(--color-text-dimmed);
    }
    
    .editor-memories-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 8px);
    }
    
    .editor-memory-item {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 8px);
      padding: var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-md, 8px);
    }
    
    .memory-type-badge {
      padding: 2px 8px;
      border-radius: var(--radius-sm, 4px);
      font-size: ${t.f10};
      font-weight: 500;
      text-transform: uppercase;
    }
    
    .memory-type-badge--stories { background: ${t.c4}; color: var(--color-ferni-on-surface); }
    .memory-type-badge--wisdom { background: ${t.c9}; color: ${t.c10}; }
    .memory-type-badge--sharedMoments { background: ${t.c11}; color: ${t.c12}; }
    .memory-type-badge--journalEntries { background: ${t.c13}; color: ${t.c14}; }
    
    .memory-content {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    
    .memory-title {
      font-size: ${t.f5};
      color: var(--color-text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }`;
}

function part2(t: EditorCssTokens): string {
  return `    
    .memory-date {
      font-size: ${t.f4};
      color: var(--color-text-dimmed);
    }
    
    .memory-delete-btn {
      padding: var(--space-xs, 6px);
      background: transparent;
      border: none;
      border-radius: var(--radius-sm, 4px);
      color: var(--color-text-dimmed);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }
    
    .memory-delete-btn:hover {
      background: ${t.c15};
      color: ${t.c8};
    }
    
    /* Footer */
    .editor-footer {
      padding: var(--space-md, 16px) var(--space-lg, 24px);
      border-top: 1px solid var(--color-border-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    
    .editor-footer-actions {
      display: flex;
      gap: var(--space-sm, 8px);
    }
    
    .editor-btn {
      display: flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-sm, 12px) var(--space-md, 16px);
      border-radius: var(--radius-lg, 12px);
      font-size: ${t.f5};
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
      border: none;
    }
    
    .editor-btn:focus-visible {
      outline: 2px solid var(--color-accent);
      outline-offset: 2px;
    }
    
    .editor-btn--secondary {
      background: transparent;
      color: var(--color-text-muted);
    }
    
    .editor-btn--secondary:hover {
      color: var(--color-text-primary);
    }
    
    .editor-btn--primary {
      background: ${t.c6};
      color: var(--color-text-on-accent);
    }
    
    .editor-btn--primary:hover:not(:disabled) {
      filter: brightness(1.1);
    }
    
    .editor-btn--primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    
    .editor-btn--danger {
      background: transparent;
      color: var(--color-text-muted);
    }
    
    .editor-btn--danger:hover {
      background: ${t.c15};
      color: ${t.c8};
    }
    
    .spinner {
      width: 14px;
      height: 14px;
      border: 2px solid ${t.c16};
      border-top-color: white;
      border-radius: 50%;
      animation: spin ${t.d1} linear infinite;
    }
    
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    
    /* Responsive */
    @media (max-width: 640px) {
      .editor-container {
        width: 100vw;
        height: 100vh;
        max-height: 100vh;
        border-radius: 0;
      }
      
      .editor-profiles {
        grid-template-columns: 1fr;
      }
    }
  `;
}

export function getEditorSectionStyles(t: EditorCssTokens): string {
  return `${part1(t)}\n${part2(t)}`;
}
