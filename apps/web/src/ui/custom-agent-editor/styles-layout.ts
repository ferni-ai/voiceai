/**
 * Custom Agent Editor Shell, Header & Tab Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module custom-agent-editor/styles-layout
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EditorCssTokens } from './types.js';

function part1(t: EditorCssTokens): string {
  return `
    .agent-editor-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }
    
    .agent-editor-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }
    
    .editor-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.c1};
    }

    .editor-container {
      position: relative;
      width: 90vw;
      max-width: clamp(448px, 90vw, 640px);
      max-height: 85vh;
      background: ${t.c2};
      border: 1px solid ${t.c3};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.s1};
      transform: scale(0.95);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    
    .agent-editor-overlay.open .editor-container {
      transform: scale(1);
    }
    
    /* Header */
    .editor-header {
      padding: var(--space-lg, 24px);
      border-bottom: 1px solid var(--color-border-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    
    .editor-header-content {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
    }
    
    .editor-avatar {
      width: 48px;
      height: 48px;
      border-radius: var(--radius-lg, 12px);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: ${t.f1};
      font-weight: 600;
      color: white;
    }
    
    .editor-title {
      font-size: ${t.f2};
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0;
    }
    
    .editor-subtitle {
      font-size: ${t.f3};
      color: var(--color-text-muted);
    }
    
    .editor-header-actions {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 8px);
    }
    
    .editor-status {
      padding: 4px 10px;
      border-radius: var(--radius-full, 999px);
      font-size: ${t.f4};
      font-weight: 500;
      text-transform: capitalize;
    }
    
    .editor-status.status--draft {
      background: var(--color-bg-tertiary);
      color: var(--color-text-muted);
    }
    
    .editor-status.status--active {
      background: ${t.c4};
      color: var(--color-ferni-on-surface);
    }
    
    .editor-status.status--paused {
      background: rgba(var(--color-warning-rgb, 245, 158, 11), 0.2);
      color: ${t.c5};
    }
    
    .editor-close {
      background: none;
      border: none;`;
}

function part2(t: EditorCssTokens): string {
  return `      color: var(--color-text-muted);
      cursor: pointer;
      padding: var(--space-xs, 4px);
      border-radius: var(--radius-md, 8px);
      transition: all ${DURATION.FAST}ms;
    }
    
    .editor-close:hover {
      background: var(--color-bg-tertiary);
      color: var(--color-text-primary);
    }
    
    /* Tabs */
    .editor-tabs {
      display: flex;
      border-bottom: 1px solid var(--color-border-subtle);
      padding: 0 var(--space-lg, 24px);
    }
    
    .editor-tab {
      display: flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-md, 16px) var(--space-sm, 8px);
      background: none;
      border: none;
      color: var(--color-text-muted);
      font-size: ${t.f5};
      cursor: pointer;
      position: relative;
      transition: color ${DURATION.FAST}ms;
    }
    
    .editor-tab:hover {
      color: var(--color-text-secondary);
    }
    
    .editor-tab.active {
      color: var(--color-text-primary);
    }
    
    .editor-tab.active::after {
      content: '';
      position: absolute;
      bottom: -1px;
      left: 0;
      right: 0;
      height: 2px;
      background: ${t.c6};
      border-radius: 1px;
    }
    
    /* Content */
    .editor-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-lg, 24px);
    }
    
    .editor-tab-content {
      display: flex;
      flex-direction: column;
      gap: var(--space-xl, 32px);
    }
    
    .editor-section {
      display: flex;
      flex-direction: column;
      gap: var(--space-md, 16px);
    }
    
    .editor-section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    
    .editor-section-title {
      font-size: ${t.f6};
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0;
    }
    
    .editor-hint {
      font-size: ${t.f7};
      color: var(--color-text-dimmed);
      margin: 0;
    }
    
    /* Fields */
    .editor-field {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs, 4px);
    }
    
    .editor-field-label {
      font-size: ${t.f3};
      font-weight: 500;
      color: var(--color-text-primary);
    }
    
    .editor-field-input,
    .editor-field-textarea {
      padding: var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);`;
}

export function getEditorLayoutStyles(t: EditorCssTokens): string {
  return `${part1(t)}\n${part2(t)}`;
}
