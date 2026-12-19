/**
 * Practice Experience Types, Icons & CSS Token Contract
 *
 * Shared interfaces, Lucide SVG icons, and facade-owned CSS token type
 * for the self-directed guided practice experience UI.
 *
 * @module practice-experience/types
 */

export interface Practice {
  id: string;
  name: string;
  description: string;
  category: string;
  prompt?: string;
  icon?: string;
}

export interface PracticeStep {
  id: string;
  type: 'intro' | 'prompt' | 'reflection' | 'chat' | 'breathing' | 'gratitude' | 'completion';
  titleKey: string;
  contentKey: string;
  placeholderKey?: string;
  duration?: number; // in seconds for timed steps
  ferniMessageKey?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'ferni';
  content: string;
  timestamp: Date;
}

export interface PracticeState {
  isOpen: boolean;
  currentPractice: Practice | null;
  currentStepIndex: number;
  steps: PracticeStep[];
  userResponses: Map<string, string>;
  chatMessages: ChatMessage[];
  isThinking: boolean;
  isBreathing: boolean;
  breathPhase: 'inhale' | 'hold' | 'exhale' | 'rest';
}

export interface PracticeCssTokens {
  backdropBg: string;
  bgElevated: string;
  borderSubtleLow: string;
  borderSubtleMid: string;
  borderSubtleHigh: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  bgSubtle: string;
  accent: string;
  personaFerni: string;
  whiteAlphaMid: string;
  whiteAlphaHigh: string;
  shadowBreath: string;
  shadowPulseStart: string;
  shadowPulseMid: string;
  easingSpring: string;
  durZero: string;
  durFast: string;
  durMid: string;
  durSlow: string;
  durDot: string;
  durPulse: string;
  durBreath: string;
  fsTitle: string;
  fsStepTitle: string;
  fsStepContent: string;
  fsBody: string;
  fsInput: string;
  fsTimer: string;
  fsSmall: string;
}

export const PRACTICE_ICONS = {
  close: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
  send: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>`,
  arrowRight: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>`,
  arrowLeft: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>`,
  check: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20,6 9,17 4,12"/></svg>`,
  sparkles: `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>`,
  voice: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`,
};
