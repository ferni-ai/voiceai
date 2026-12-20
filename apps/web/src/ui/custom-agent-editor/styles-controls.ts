/**
 * Custom Agent Editor Form Fields, Sliders & Trait Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module custom-agent-editor/styles-controls
 */

import { DURATION } from '../../config/animation-constants.js';
import type { EditorCssTokens } from './types.js';

function part1(t: EditorCssTokens): string {
  return `      font-size: ${t.f8};
      font-family: var(--agent-editor-font, inherit);
      transition: all ${DURATION.FAST}ms;
    }
    
    .editor-field-input:focus,
    .editor-field-textarea:focus {
      outline: none;
      border-color: var(--color-accent);
      box-shadow: ${t.s2};
    }
    
    .editor-field-textarea {
      resize: vertical;
      min-height: 80px;
    }
    
    /* Status Toggle */
    .editor-status-toggle {
      display: flex;
      gap: var(--space-xs, 4px);
    }
    
    .status-option {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-muted);
      font-size: ${t.f5};
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }
    
    .status-option:hover {
      background: var(--color-bg-tertiary);
    }
    
    .status-option--active {
      border-color: var(--color-accent);
      color: var(--color-text-primary);
    }
    
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
    
    .status-dot--draft { background: var(--color-text-muted); }
    .status-dot--active { background: ${t.c7}; }
    .status-dot--paused { background: ${t.c5}; }
    
    /* Sliders */
    .editor-slider-group {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs, 4px);
    }
    
    .editor-slider-label {
      display: flex;
      justify-content: space-between;
      font-size: ${t.f3};
      color: var(--color-text-primary);
    }
    
    .editor-slider-value {
      color: var(--color-accent);
      font-weight: 500;
    }
    
    .editor-slider {
      width: 100%;
      height: 6px;
      border-radius: 3px;
      background: var(--color-bg-secondary);
      appearance: none;
      cursor: pointer;
    }
    
    .editor-slider::-webkit-slider-thumb {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: var(--color-accent);
      border: none;
      appearance: none;
      cursor: pointer;
      box-shadow: ${t.s3};
    }
    
    .editor-slider-labels {
      display: flex;
      justify-content: space-between;
      font-size: ${t.f9};
      color: var(--color-text-dimmed);
    }
    
    /* Traits */
    .editor-traits {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs, 4px);
    }
    
    .editor-trait {
      padding: var(--space-xs, 6px) var(--space-sm, 12px);
      background: transparent;
      border: 1px solid var(--color-border-subtle);`;
}

function part2(t: EditorCssTokens): string {
  return `      border-radius: var(--radius-full, 999px);
      color: var(--color-text-muted);
      font-size: ${t.f3};
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }
    
    .editor-trait:hover {
      border-color: var(--color-accent);
      color: var(--color-accent);
    }
    
    .editor-trait--selected {
      background: var(--color-accent);
      border-color: var(--color-accent);
      color: var(--color-text-on-accent);
    }
    
    /* Profiles */
    .editor-profiles {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--space-sm, 8px);
    }
    
    .editor-profile {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-md, 8px);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }
    
    .editor-profile:hover {
      background: var(--color-bg-tertiary);
    }
    
    .editor-profile--selected {
      border-color: var(--color-accent);
    }
    
    .profile-icon {
      color: var(--color-text-muted);
    }
    
    .editor-profile--selected .profile-icon {
      color: var(--color-accent);
    }
    
    .profile-name {
      font-size: ${t.f3};
      color: var(--color-text-primary);
    }
    
    /* Voice */
    .editor-voice-current {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
      padding: var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-md, 8px);
    }
    
    .voice-status {
      display: flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      font-size: ${t.f3};
    }
    
    .voice-status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
    
    .voice-status--ready .voice-status-dot { background: ${t.c7}; }
    .voice-status--processing .voice-status-dot { background: ${t.c5}; }
    .voice-status--failed .voice-status-dot { background: ${t.c8}; }
    .voice-status--pending .voice-status-dot { background: var(--color-text-muted); }
    
    .voice-type {
      color: var(--color-text-muted);
      font-size: ${t.f3};
      margin: 0;
    }
    
    .editor-voice-grid {
      display: grid;
      gap: var(--space-sm, 8px);
    }
    
    .editor-voice-card {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
      padding: var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border: 2px solid transparent;`;
}

export function getEditorControlStyles(t: EditorCssTokens): string {
  return `${part1(t)}\n${part2(t)}`;
}
