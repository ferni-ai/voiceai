/**
 * Presence UI Shared State & Timing
 *
 * Holds shared DOM references, animation handles, timeout tracking,
 * and state-derived breathing parameters for the presence UI modules.
 *
 * @module presence/state
 */

import {
  AVATAR_BREATH_TIMING,
  REACTION_PHASES,
  getAvatarParams,
  type AvatarSquashStretchParams,
  type SpeakingIntensity,
  type VoiceEmotion,
} from '@design-system/tokens';
import { createLogger } from '../../utils/logger.js';
import { createTimeoutTracker } from '../../utils/tracked-timeout.js';

export const presenceLog = createLogger('PresenceUI');

// FIX BUG: Track all setTimeout calls for proper cleanup
const { trackedTimeout, clearAll } = createTimeoutTracker();
export { trackedTimeout, clearAll as clearAllPresenceTimeouts };

export const TIMING = {
  breath: parseInt(AVATAR_BREATH_TIMING.idle),
  breathConnected: parseInt(AVATAR_BREATH_TIMING.connected),
  breathSpeaking: parseInt(AVATAR_BREATH_TIMING.speaking),
  breathListening: parseInt(AVATAR_BREATH_TIMING.listening),
  glowPhaseOffset: 0.23, // Secondary action offset (slightly out of sync)
  reactionAnticipation: parseInt(REACTION_PHASES.anticipation),
  reactionFollow: parseInt(REACTION_PHASES.followThrough),
};

export interface PresenceRuntimeState {
  avatarElement: HTMLElement | null;
  avatarContainer: HTMLElement | null;
  isConnected: boolean;
  isSpeaking: boolean;
  isListening: boolean;
  breathingAnimation: Animation | null;
  glowAnimation: Animation | null;
  leanInAnimation: Animation | null;
  stopSettleOnHold: (() => void) | null;
  lastMouseX: number;
  lastMouseY: number;
  currentEmotion: VoiceEmotion;
  currentIntensity: SpeakingIntensity;
  currentOffsetX: number;
  currentOffsetY: number;
  eyeTrackingFrame: number | null;
  blinkTimeoutId: ReturnType<typeof setTimeout> | null;
  lastBlinkTime: number;
  microIdleAnimation: Animation | null;
  microIdleTimeoutId: ReturnType<typeof setTimeout> | null;
  voicePulseEnabled: boolean;
  customBreathDuration: number;
}

export const presenceState: PresenceRuntimeState = {
  avatarElement: null,
  avatarContainer: null,
  isConnected: false,
  isSpeaking: false,
  isListening: false,
  breathingAnimation: null,
  glowAnimation: null,
  leanInAnimation: null,
  stopSettleOnHold: null,
  lastMouseX: 0,
  lastMouseY: 0,
  currentEmotion: 'neutral',
  currentIntensity: 'normal',
  currentOffsetX: 0,
  currentOffsetY: 0,
  eyeTrackingFrame: null,
  blinkTimeoutId: null,
  lastBlinkTime: 0,
  microIdleAnimation: null,
  microIdleTimeoutId: null,
  voicePulseEnabled: true,
  customBreathDuration: 0,
};

/**
 * Get the current avatar state for animation parameters.
 */
export function getCurrentState(): 'idle' | 'connected' | 'speaking' | 'listening' {
  if (presenceState.isSpeaking) return 'speaking';
  if (presenceState.isListening) return 'listening';
  if (presenceState.isConnected) return 'connected';
  return 'idle';
}

/**
 * Get the character animation parameters for current state.
 * Uses design system constants for consistency.
 */
export function getCharacterParams(): AvatarSquashStretchParams {
  return getAvatarParams(getCurrentState());
}

/**
 * Get breathing duration based on state.
 * Speaking = faster, more energetic breathing.
 * Uses design system constants for consistency.
 */
export function getBreathingDuration(): number {
  const state = getCurrentState();
  switch (state) {
    case 'speaking':
      return TIMING.breathSpeaking;
    case 'listening':
      return TIMING.breathListening;
    case 'connected':
      return TIMING.breathConnected;
    default:
      return TIMING.breath;
  }
}
