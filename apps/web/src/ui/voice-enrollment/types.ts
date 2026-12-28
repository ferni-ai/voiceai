/**
 * Shared types for Voice Enrollment UI.
 *
 * @module ui/voice-enrollment/types
 */

import type { EnrollmentProgress, VoiceProfile } from '../../services/voice-auth.service.js';
import type { EnrollmentState } from '../voice-enrollment-content.js';

export interface VoiceEnrollmentOptions {
  onComplete?: (profile: VoiceProfile) => void;
  onCancel?: () => void;
}

export interface VoiceEnrollmentCssTokens {
  backdropBg: string;
  cardBg: string;
  borderSubtleWarm: string;
  borderSubtle08: string;
  textPrimary: string;
  bgSubtle05: string;
  bgSubtle10: string;
  bgHover10: string;
  textSecondary: string;
  textMuted: string;
  personaPrimary: string;
  personaSecondary: string;
  destructive: string;
  dangerHoverBg: string;
  warning: string;
  cardShadow: string;
  recordingRingShadow: string;
  micPulseAnimation: string;
  dotPulseAnimation: string;
  fs11: string;
  fs12: string;
  fs13: string;
  fs14: string;
  fs15: string;
  fs20: string;
  fs22: string;
  fs24: string;
  fs32: string;
}

export interface EnrollmentFlowDeps {
  getModal: () => HTMLElement | null;
  getOptions: () => VoiceEnrollmentOptions;
  getProgress: () => EnrollmentProgress | null;
  setProgress: (next: EnrollmentProgress | null) => void;
  setAudioLevel: (level: number) => void;
  setState: (state: EnrollmentState, data?: unknown) => void;
  log: { error: (...args: unknown[]) => void };
}
