/**
 * Avatar Feedback UI - Visual Communication with Subtle Context
 *
 * Thin facade orchestrating status whispers, persona idle behaviors,
 * core visual feedback states, music presence, micro-reactions, and
 * drag-drop eating animations via ./avatar-feedback/.
 *
 * @module avatar-feedback.ui
 */

import { t } from '../i18n/index.js';
import {
  feedbackConnecting,
  feedbackDisconnected,
  feedbackListening,
  feedbackStopConnecting,
  feedbackStopThinking,
  feedbackThinking,
} from './avatar-feedback/connection-states.js';
import {
  feedbackError,
  feedbackInfo,
  feedbackSuccess,
  feedbackWarning,
} from './avatar-feedback/core-states.js';
import { isAvatarEating, setupAvatarDropZoneWithCopy } from './avatar-feedback/eating.js';
import {
  feedbackDucking,
  feedbackFading,
  feedbackMusicPresence,
  feedbackStopDancing,
  feedbackUnduck,
  isAvatarDancing,
} from './avatar-feedback/music.js';
import {
  setEntranceComplete,
  setPersona,
  stopPersonaIdleBehaviors,
} from './avatar-feedback/persona-idle.js';
import {
  playPixarReaction,
  triggerRandomReaction,
  triggerReaction,
} from './avatar-feedback/reactions.js';
import {
  clearAllTrackedTimeouts,
  feedbackState,
  setAvatarFeedbackTokens,
} from './avatar-feedback/state.js';
import type { AvatarFeedbackTokens } from './avatar-feedback/types.js';
import {
  createStatusWhisperElement,
  hideStatusWhisper,
  whisperStatus,
} from './avatar-feedback/whisper.js';
import { resetAvatarSlot } from './avatar-slot.ui.js';

const AVATAR_FEEDBACK_TOKENS: AvatarFeedbackTokens = {
  personaOnPrimary: 'var(--persona-on-primary, #ffffff)',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaSecondary: 'var(--persona-secondary, #3d5a35)',
  textInverse: 'var(--color-text-inverse, #faf8f5)',
  semanticError: 'var(--color-semantic-error, #a65a52)',
  semanticErrorBorder: 'rgba(166, 90, 82, 0.8)',
  semanticWarning: 'var(--color-semantic-warning, #a6854a)',
  semanticWarningBorder: 'rgba(166, 133, 74, 0.8)',
  fallbackColor: '#ffffff',
  fallbackBg: 'rgba(0,0,0,0.8)',
  fallbackBorder: 'rgba(255,255,255,0.1)',
  errorRingColor: 'var(--color-error, #7a5a52)',
  shadowWhisper: '0 4px 16px rgba(0, 0, 0, 0.08)',
  shadowRingOff: '0 0 0 transparent',
  shadowRingPeak: '0 0 8px var(--persona-glow)',
  shadowRingRest: '0 0 4px var(--persona-glow)',
  shadowDonutClosed: 'inset 0 0 0 0 rgba(0,0,0,0)',
  shadowDonutOpen: 'inset 0 0 0 20px var(--color-bg-primary, #1a1612)',
  easingStandard: 'cubic-bezier(0.4, 0, 0.2, 1)',
  easingSpring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

setAvatarFeedbackTokens(AVATAR_FEEDBACK_TOKENS);

export {
  feedbackConnecting,
  feedbackDisconnected,
  feedbackDucking,
  feedbackError,
  feedbackFading,
  feedbackInfo,
  feedbackListening,
  feedbackMusicPresence,
  feedbackStopConnecting,
  feedbackStopDancing,
  feedbackStopThinking,
  feedbackSuccess,
  feedbackThinking,
  feedbackUnduck,
  feedbackWarning,
  hideStatusWhisper,
  isAvatarDancing,
  isAvatarEating,
  playPixarReaction,
  setEntranceComplete,
  setPersona,
  triggerRandomReaction,
  triggerReaction,
  whisperStatus,
};

export function initAvatarFeedback(): void {
  feedbackState.avatar = document.getElementById('coachAvatar');
  feedbackState.avatarContainer = document.getElementById('coach');
  feedbackState.avatarRing = document.getElementById('avatarRing');

  createStatusWhisperElement();

  feedbackState.pendingIdleStart = true;
  feedbackState.entranceComplete = false;
}

export function setupAvatarDropZone(onAgentDropped: (agentId: string) => void): void {
  setupAvatarDropZoneWithCopy(onAgentDropped, () => t('avatarFeedback.nomNom'));
}

export function dispose(): void {
  clearAllTrackedTimeouts();

  stopPersonaIdleBehaviors();
  feedbackStopDancing();
  feedbackStopConnecting();
  feedbackStopThinking();
  hideStatusWhisper();
  resetAvatarSlot();

  feedbackState.avatar = null;
  feedbackState.avatarContainer = null;
  feedbackState.avatarRing = null;
  feedbackState.statusWhisperElement = null;

  feedbackState.entranceComplete = false;
  feedbackState.pendingIdleStart = false;
}

export const avatarFeedback = {
  init: initAvatarFeedback,
  dispose,
  setPersona,
  setEntranceComplete,
  success: feedbackSuccess,
  error: feedbackError,
  warning: feedbackWarning,
  info: feedbackInfo,
  connecting: feedbackConnecting,
  stopConnecting: feedbackStopConnecting,
  disconnected: feedbackDisconnected,
  listening: feedbackListening,
  thinking: feedbackThinking,
  stopThinking: feedbackStopThinking,
  musicPresence: feedbackMusicPresence,
  dancing: feedbackMusicPresence,
  ducking: feedbackDucking,
  unduck: feedbackUnduck,
  fading: feedbackFading,
  stopDancing: feedbackStopDancing,
  isDancing: isAvatarDancing,
  whisper: whisperStatus,
  hideWhisper: hideStatusWhisper,
  setupDropZone: setupAvatarDropZone,
  isEating: isAvatarEating,
  react: triggerReaction,
  reactRandom: triggerRandomReaction,
  pixarReact: playPixarReaction,
};

export default avatarFeedback;
