/**
 * Custom Agent Editor Types
 *
 * Shared state, tab, memory category, and CSS token interfaces for
 * custom-agent-editor.ui.ts and its sibling modules.
 *
 * @module custom-agent-editor/types
 */

import type { CustomAgent } from '../../services/custom-agent.service.js';

export type EditorTabId = 'info' | 'personality' | 'voice' | 'memories';

export type MemoryCategory = 'stories' | 'wisdom' | 'sharedMoments' | 'journalEntries';

export interface EditorState {
  modal: HTMLElement | null;
  currentAgent: CustomAgent | null;
  activeTab: EditorTabId;
  hasUnsavedChanges: boolean;
}

export interface EditorCssTokens {
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c6: string;
  c7: string;
  c8: string;
  c9: string;
  c10: string;
  c11: string;
  c12: string;
  c13: string;
  c14: string;
  c15: string;
  c16: string;
  s1: string;
  s2: string;
  s3: string;
  d1: string;
  f1: string;
  f2: string;
  f3: string;
  f4: string;
  f5: string;
  f6: string;
  f7: string;
  f8: string;
  f9: string;
  f10: string;
}
