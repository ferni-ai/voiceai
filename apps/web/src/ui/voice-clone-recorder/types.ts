/**
 * Voice Clone Recorder Types, Prompt Catalog & Helpers
 *
 * @module voice-clone-recorder/types
 */

import { t } from '../../i18n/index.js';
import type { CustomAgent } from '../../services/custom-agent.service.js';

export interface VoiceSample {
  id: string;
  promptId: string;
  audioBlob: Blob;
  audioUrl: string;
  duration: number;
  quality: 'poor' | 'good' | 'excellent';
  recordedAt: string;
}

export interface RecordingPrompt {
  id: string;
  category: 'intro' | 'emotion' | 'range' | 'conversation';
  textKey: string;
  tipKey?: string;
  minDuration: number;
  maxDuration: number;
}

export interface VcrCssTokens {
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
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  s5: string;
  d1: string;
  d2: string;
  fs07: string;
  fs075: string;
  fs08: string;
  fs085: string;
  fs09: string;
  fs10: string;
  fs11: string;
  fs12: string;
  fs15: string;
  barColor: (hue: number) => string;
}

export interface RecorderRenderState {
  currentAgent: CustomAgent | null;
  samples: VoiceSample[];
  currentPromptIndex: number;
  isRecording: boolean;
  recordingStartTime: number | null;
}

export const MIN_SAMPLES_REQUIRED = 5;

function prompt(
  id: string,
  category: RecordingPrompt['category'],
  key: string,
  minDuration: number,
  maxDuration: number
): RecordingPrompt {
  return {
    id,
    category,
    textKey: `voiceCloneRecorder.prompts.${key}.text`,
    tipKey: `voiceCloneRecorder.prompts.${key}.tip`,
    minDuration,
    maxDuration,
  };
}

export const RECORDING_PROMPTS: RecordingPrompt[] = [
  // Intro prompts - natural speech
  prompt('intro-1', 'intro', 'intro1', 5, 15),
  prompt('intro-2', 'intro', 'intro2', 5, 15),
  prompt('intro-3', 'intro', 'intro3', 5, 15),
  // Emotion prompts - varied tones
  prompt('emotion-1', 'emotion', 'emotion1', 4, 10),
  prompt('emotion-2', 'emotion', 'emotion2', 4, 10),
  prompt('emotion-3', 'emotion', 'emotion3', 5, 12),
  // Range prompts - varied speech patterns
  prompt('range-1', 'range', 'range1', 5, 12),
  prompt('range-2', 'range', 'range2', 5, 12),
  prompt('range-3', 'range', 'range3', 5, 12),
  // Conversation prompts - natural flow
  prompt('conversation-1', 'conversation', 'conversation1', 5, 15),
  prompt('conversation-2', 'conversation', 'conversation2', 5, 15),
];

export const STOP_ICON = `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`;
export const RECORD_ICON = `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="8"/></svg>`;

export function getMimeType(): string {
  const preferred = 'audio/webm';
  const alternative = 'audio/mp4';
  if (MediaRecorder.isTypeSupported(`${preferred};codecs=opus`)) {
    return preferred;
  }
  if (MediaRecorder.isTypeSupported(`${alternative};codecs=mp4a.40.2`)) {
    return alternative;
  }
  return preferred;
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function assessQuality(duration: number, avgVolume: number): VoiceSample['quality'] {
  if (duration < 3 || avgVolume < 0.1) return 'poor';
  if (duration >= 5 && avgVolume >= 0.3) return 'excellent';
  return 'good';
}

export function promptCategoryLabel(category: RecordingPrompt['category']): string {
  return {
    intro: t('voiceCloneRecorder.categoryIntro'),
    emotion: t('voiceCloneRecorder.categoryEmotion'),
    range: t('voiceCloneRecorder.categoryRange'),
    conversation: t('voiceCloneRecorder.categoryConversation'),
  }[category];
}

export function getCategoryIcon(category: RecordingPrompt['category']): string {
  switch (category) {
    case 'intro':
      return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
    case 'emotion':
      return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>`;
    case 'range':
      return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/></svg>`;
    case 'conversation':
      return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
    default:
      return '';
  }
}
