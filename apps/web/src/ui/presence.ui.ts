/**
 * Presence UI - Ferni Character Life Effects
 *
 * Thin facade orchestrating avatar breathing, attentive lean-in, eye tracking,
 * blinking, micro-idle movements, voice emotion glow, reactions, farewell
 * ceremony, and breath sync via ./presence/.
 *
 * @module presence.ui
 */

import { disposeGaze, initGaze } from './avatar-motion/gaze.js';
import { onCrisisHoldStart } from './face/crisis-face-hold.js';
import {
  disposeAudioSpringPresence,
  initAudioSpringPresence,
  onAudioSpringSpeakingChange,
  updateAudioSpringVolume,
} from './presence/audio-spring-physics.js';
import {
  handleBreathSync,
  resetBreathSync,
  settleForHold,
  startAttentiveLeanIn,
  startBreathingAnimation,
  stopAttentiveLeanIn,
  updateBreathingAnimation,
} from './presence/breathing.js';
import { farewell, resetFromSettling, settling } from './presence/ceremony.js';
import {
  blink,
  handleMouseMove,
  performBlink,
  startBlinking,
  startEyeTracking,
  startMicroIdleMovements,
  stopBlinking,
  stopEyeTracking,
  stopMicroIdleMovements,
} from './presence/idle-behaviors.js';
import {
  attentiveLean,
  bounce,
  curiousTilt,
  joy,
  nod,
  pulse,
  react,
  shake,
} from './presence/reactions.js';
import {
  clearAllPresenceTimeouts,
  presenceLog,
  presenceState,
  trackedTimeout,
} from './presence/state.js';
import {
  flashEmotion,
  getVoiceEmotion,
  setSpeakingIntensity,
  setVoiceEmotion,
  updateVoiceGlowState,
} from './presence/voice-glow.js';
import { speakingSystem } from './speaking-system.ui.js';

export {
  attentiveLean,
  blink,
  bounce,
  curiousTilt,
  farewell,
  flashEmotion,
  getVoiceEmotion,
  joy,
  nod,
  pulse,
  react,
  resetBreathSync,
  resetFromSettling,
  setSpeakingIntensity,
  setVoiceEmotion,
  settling,
  shake,
};

export function initPresenceUI(): void {
  presenceState.avatarElement = document.getElementById('coachAvatar');
  presenceState.avatarContainer = document.querySelector('.avatar-container');

  if (!presenceState.avatarElement) {
    presenceLog.warn('Avatar element not found');
    return;
  }

  document.addEventListener('mousemove', handleMouseMove, { passive: true });
  startBreathingAnimation();

  if (!initGaze()) startEyeTracking(); // ferni:gaze owns the eyes when on, else mouse tracking

  startBlinking();
  startMicroIdleMovements();
  presenceState.stopSettleOnHold ??= onCrisisHoldStart(settleForHold);

  speakingSystem.init();
  initAudioSpringPresence(presenceState.avatarContainer);
  presenceLog.debug('Three-layer speaking system initialized');

  document.addEventListener('ferni:breath-sync', handleBreathSync as EventListener);
  presenceLog.debug('Ferni EQ breath sync listener initialized');
}

export function setVoiceVolume(volume: number): void {
  if (presenceState.isSpeaking && presenceState.voicePulseEnabled) {
    const clamped = Math.max(0, Math.min(1, volume));
    speakingSystem.updateVolume(clamped);
    updateAudioSpringVolume(clamped);
  }
}

export function setVoicePulseEnabled(enabled: boolean): void {
  presenceState.voicePulseEnabled = enabled;
  if (!enabled) speakingSystem.updateVolume(0);
}

export function isVoicePulseEnabled(): boolean {
  return presenceState.voicePulseEnabled;
}

export function setConnected(connected: boolean): void {
  const wasConnected = presenceState.isConnected;
  presenceState.isConnected = connected;

  if (presenceState.avatarElement) {
    presenceState.avatarElement.classList.toggle('presence-connected', connected);
  }

  if (wasConnected !== connected) {
    updateBreathingAnimation();
  }
}

export function setSpeaking(speaking: boolean): void {
  const wasSpeaking = presenceState.isSpeaking;
  presenceState.isSpeaking = speaking;

  if (presenceState.avatarElement) {
    presenceState.avatarElement.classList.toggle('presence-speaking', speaking);
  }

  if (wasSpeaking !== speaking) {
    updateBreathingAnimation();

    if (speaking) {
      speakingSystem.start();
    } else {
      speakingSystem.stop();
    }
    onAudioSpringSpeakingChange(speaking);

    if (wasSpeaking && !speaking) {
      trackedTimeout(() => performBlink(), 200);
    }
  }

  updateVoiceGlowState();
}

export function setListening(listening: boolean): void {
  const wasListening = presenceState.isListening;
  presenceState.isListening = listening;

  if (presenceState.avatarElement) {
    presenceState.avatarElement.classList.toggle('presence-listening', listening);
  }

  if (wasListening !== listening) {
    updateBreathingAnimation();

    if (!wasListening && listening) {
      performBlink();
    }

    if (listening) {
      startAttentiveLeanIn();
    } else {
      stopAttentiveLeanIn();
    }
  }

  updateVoiceGlowState();
}

export function dispose(): void {
  clearAllPresenceTimeouts();

  stopEyeTracking();
  disposeGaze();
  stopBlinking();
  stopMicroIdleMovements();
  disposeAudioSpringPresence();
  presenceState.stopSettleOnHold?.();
  presenceState.stopSettleOnHold = null;

  if (presenceState.breathingAnimation) {
    presenceState.breathingAnimation.cancel();
    presenceState.breathingAnimation = null;
  }

  if (presenceState.glowAnimation) {
    presenceState.glowAnimation.cancel();
    presenceState.glowAnimation = null;
  }

  document.removeEventListener('mousemove', handleMouseMove);

  if (presenceState.avatarContainer) {
    presenceState.avatarContainer.style.removeProperty('--eye-offset-x');
    presenceState.avatarContainer.style.removeProperty('--eye-offset-y');
    presenceState.avatarContainer.style.transform = '';
    presenceState.avatarContainer.style.transition = '';
  }

  presenceState.avatarElement = null;
  presenceState.avatarContainer = null;
  presenceState.currentOffsetX = 0;
  presenceState.currentOffsetY = 0;
}

export const presenceUI = {
  init: initPresenceUI,
  setConnected,
  setSpeaking,
  setListening,
  setVoiceEmotion,
  setSpeakingIntensity,
  getVoiceEmotion,
  flashEmotion,
  react,
  nod,
  shake,
  bounce,
  pulse,
  curiousTilt,
  joy,
  attentiveLean,
  farewell,
  settling,
  resetFromSettling,
  blink,
  resetBreathSync,
  setVoiceVolume,
  setVoicePulseEnabled,
  isVoicePulseEnabled,
  dispose,
};
