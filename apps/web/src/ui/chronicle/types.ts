/**
 * Chronicle UI Types
 *
 * @module ui/chronicle/types
 */

import type * as entriesUi from '../chronicle-entries.ui.js';

export interface JournalEntry {
  id: string;
  content: string;
  mood?: string;
  themes?: string[];
  createdAt: string;
  source: 'voice' | 'text' | 'auto';
  editable: boolean;
}

export type JournalInsight = entriesUi.ChronicleInsight;

export type TimeContext = 'morning' | 'afternoon' | 'evening' | 'night';

export interface ChronicleData {
  greeting: string;
  timeContext: TimeContext;
  entries: JournalEntry[];
  insights: JournalInsight[];
  loadError?: entriesUi.LoadError;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'past-self' | 'notice';
  content: string;
  timestamp: Date;
}

export interface ChronicleState {
  isOpen: boolean;
  isLoading: boolean;
  data: ChronicleData | null;
  activeSection: 'capture' | 'converse' | null;
  textEntry: string;
  chatMessages: ChatMessage[];
  isThinking: boolean;
  agentId: string | null;
}

export interface OpenChronicleOptions {
  initialPrompt?: string;
}

export interface ChronicleCssTokens {
  cBackdrop: string;
  cBgElevated: string;
  cBorder06: string;
  cBorder08: string;
  cBorder10: string;
  cSubtle02: string;
  cSubtle04: string;
  cBorderSubtle04: string;
  cAccent: string;
  cAccent05: string;
  cAccent08: string;
  cAccent10: string;
  cFerni: string;
  cTextPrimary: string;
  cTextSecondary: string;
  cTextMuted: string;
  shSaveHover: string;
  eSpring: string;
  d0: string;
  d02: string;
  d03: string;
  d04: string;
  d08: string;
  d14: string;
  fs07: string;
  fs075: string;
  fs08: string;
  fs085: string;
  fs09: string;
  fs095: string;
  fs1: string;
  fs11: string;
  fs125: string;
  fs15: string;
}
