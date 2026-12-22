/**
 * Presence UI Voice Emotion Glow
 *
 * Manages voice emotion attributes, speaking intensity, glow state classes,
 * and transient emotion flashes.
 *
 * @module presence/voice-glow
 */

import {
  VOICE_GLOW_TRANSITIONS,
  applyVoiceGlow,
  type SpeakingIntensity,
  type VoiceEmotion,
} from '@design-system/tokens';
import { crisisFaceAllows } from '../face/crisis-face-hold.js';
import { presenceState, trackedTimeout } from './state.js';

/**
 * Set the current voice emotion: the glow, and the legacy data-emotion eye shapes
 * (which animate even under the face engine), so the crisis hold gates it.
 * @param emotion - The emotion to display (happy, calm, excited, etc.)
 * @param animate - Whether to animate the transition (default: true)
 */
export function setVoiceEmotion(emotion: VoiceEmotion, animate: boolean = true): void {
  if (presenceState.currentEmotion === emotion || !crisisFaceAllows(emotion)) return;

  presenceState.currentEmotion = emotion;

  if (presenceState.avatarContainer) {
    if (animate) {
      presenceState.avatarContainer.classList.add('transitioning');
      presenceState.avatarContainer.style.setProperty(
        '--glow-transition',
        VOICE_GLOW_TRANSITIONS.emotionChange
      );
    }

    presenceState.avatarContainer.setAttribute('data-emotion', emotion);
    applyVoiceGlow(presenceState.avatarContainer, emotion, presenceState.currentIntensity);

    if (animate) {
      trackedTimeout(() => {
        presenceState.avatarContainer?.classList.remove('transitioning');
      }, 800);
    }
  }
}

/**
 * Set the speaking intensity.
 * This affects the glow spread and brightness.
 *
 * @param intensity - whisper, normal, emphasis, or exclamation
 */
export function setSpeakingIntensity(intensity: SpeakingIntensity): void {
  if (presenceState.currentIntensity === intensity) return;

  presenceState.currentIntensity = intensity;

  if (presenceState.avatarContainer) {
    presenceState.avatarContainer.setAttribute('data-intensity', intensity);
    applyVoiceGlow(presenceState.avatarContainer, presenceState.currentEmotion, intensity);
  }
}

/**
 * Update the voice glow state based on speaking/listening.
 */
export function updateVoiceGlowState(): void {
  if (!presenceState.avatarContainer) return;

  presenceState.avatarContainer.classList.remove('speaking', 'listening', 'idle');

  if (presenceState.isSpeaking) {
    presenceState.avatarContainer.classList.add('voice-glow', 'speaking');
  } else if (presenceState.isListening) {
    presenceState.avatarContainer.classList.add('voice-glow', 'listening');
  } else {
    presenceState.avatarContainer.classList.add('voice-glow', 'idle');
  }
}

/**
 * Get the current voice emotion.
 */
export function getVoiceEmotion(): VoiceEmotion {
  return presenceState.currentEmotion;
}

/**
 * Quick flash of emotion (for reactions).
 * Shows the emotion briefly then returns to previous.
 */
export function flashEmotion(emotion: VoiceEmotion, durationMs: number = 600): void {
  const previousEmotion = presenceState.currentEmotion;

  setVoiceEmotion(emotion, false);

  if (presenceState.avatarContainer) {
    presenceState.avatarContainer.style.setProperty(
      '--glow-transition',
      VOICE_GLOW_TRANSITIONS.speakingStart
    );
  }

  trackedTimeout(() => {
    setVoiceEmotion(previousEmotion, true);
  }, durationMs);
}
