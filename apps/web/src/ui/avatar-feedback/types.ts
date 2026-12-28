/**
 * Avatar Feedback Types & Token Contract
 *
 * Shared types for whisper styling, reactions, and facade-owned
 * design literal tokens.
 *
 * @module avatar-feedback/types
 */

export type WhisperType = 'info' | 'success' | 'error' | 'warning';

export type ReactionType = 'happy' | 'curious' | 'empathy' | 'laugh' | 'surprise';

export type PixarReactionType = 'nod' | 'shake' | 'bounce' | 'pulse';

export interface WhisperStyleConfig {
  color: string;
  bgColor: string;
  borderColor: string;
}

export interface AvatarFeedbackTokens {
  personaOnPrimary: string;
  personaPrimary: string;
  personaSecondary: string;
  textInverse: string;
  semanticError: string;
  semanticErrorBorder: string;
  semanticWarning: string;
  semanticWarningBorder: string;
  fallbackColor: string;
  fallbackBg: string;
  fallbackBorder: string;
  errorRingColor: string;
  shadowWhisper: string;
  shadowRingOff: string;
  shadowRingPeak: string;
  shadowRingRest: string;
  shadowDonutClosed: string;
  shadowDonutOpen: string;
  easingStandard: string;
  easingSpring: string;
}
