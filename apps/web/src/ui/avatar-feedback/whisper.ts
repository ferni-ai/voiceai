/**
 * Avatar Feedback Status Whisper
 *
 * Subtle pill below the avatar sharing the avatar slot by priority.
 *
 * @module avatar-feedback/whisper
 */

import { requestWhisperSlot, setWhisperOwnsSlot } from '../avatar-slot.ui.js';
import { feedbackState, getAvatarFeedbackTokens, trackedTimeout } from './state.js';
import type { WhisperStyleConfig, WhisperType } from './types.js';

function getWhisperTypeStyles(): Record<string, WhisperStyleConfig> {
  const tokens = getAvatarFeedbackTokens();
  return {
    success: {
      color: tokens.personaOnPrimary,
      bgColor: tokens.personaPrimary,
      borderColor: tokens.personaSecondary,
    },
    error: {
      color: tokens.textInverse,
      bgColor: tokens.semanticError,
      borderColor: tokens.semanticErrorBorder,
    },
    warning: {
      color: tokens.textInverse,
      bgColor: tokens.semanticWarning,
      borderColor: tokens.semanticWarningBorder,
    },
    info: {
      color: tokens.personaOnPrimary,
      bgColor: tokens.personaPrimary,
      borderColor: tokens.personaSecondary,
    },
  };
}

/**
 * Create the status whisper element.
 */
export function createStatusWhisperElement(): void {
  if (feedbackState.statusWhisperElement || !feedbackState.avatarContainer) return;

  const tokens = getAvatarFeedbackTokens();
  const el = document.createElement('div');
  el.id = 'statusWhisper';
  el.className = 'status-whisper';
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');

  el.style.cssText = `
    position: absolute;
    bottom: -36px;
    left: 50%;
    transform: translateX(-50%) translateY(8px) scale(0.95);
    padding: var(--space-xs, 4px) var(--space-sm, 8px);
    background: ${tokens.personaPrimary};
    border: 1px solid ${tokens.personaSecondary};
    border-radius: var(--radius-full, 9999px);
    font-family: var(--font-body, 'Inter', -apple-system, sans-serif);
    font-size: var(--text-sm, 13px);
    font-weight: 500;
    letter-spacing: 0.01em;
    color: ${tokens.personaOnPrimary};
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    z-index: var(--z-docked);
    box-shadow: ${tokens.shadowWhisper};
    transition:
      opacity 0.35s ${tokens.easingStandard},
      transform 0.35s ${tokens.easingSpring};
    will-change: opacity, transform;
  `;

  feedbackState.statusWhisperElement = el;
  feedbackState.avatarContainer.appendChild(el);
}

function showWhisperNow(message: string, type: string, durationMs: number): void {
  const el = feedbackState.statusWhisperElement;
  if (!el) return;
  if (message === feedbackState.lastWhisperMessage && el.style.opacity === '1') {
    return;
  }
  feedbackState.lastWhisperMessage = message;

  if (feedbackState.statusWhisperTimeout) {
    clearTimeout(feedbackState.statusWhisperTimeout);
  }

  const tokens = getAvatarFeedbackTokens();
  const styles = getWhisperTypeStyles();
  const typeStyle = styles[type] ?? styles.info;
  el.style.color = typeStyle?.color ?? tokens.fallbackColor;
  el.style.background = typeStyle?.bgColor ?? tokens.fallbackBg;
  el.style.borderColor = typeStyle?.borderColor ?? tokens.fallbackBorder;

  el.textContent = message;
  el.style.opacity = '1';
  el.style.transform = 'translateX(-50%) translateY(0) scale(1)';
  setWhisperOwnsSlot(feedbackState.avatarContainer, true);

  if (durationMs > 0) {
    feedbackState.statusWhisperTimeout = setTimeout(hideStatusWhisper, durationMs);
  }
}

/**
 * Show a brief whisper message near the avatar, once the slot is free of a
 * handoff caption. The thinking indicator yields to it while it shows.
 */
export function whisperStatus(
  message: string,
  type: WhisperType = 'info',
  durationMs: number = 2500
): void {
  requestWhisperSlot(() => showWhisperNow(message, type, durationMs));
}

/**
 * Hide the status whisper with smooth exit animation.
 */
export function hideStatusWhisper(): void {
  const el = feedbackState.statusWhisperElement;
  if (!el) return;

  el.style.opacity = '0';
  el.style.transform = 'translateX(-50%) translateY(8px) scale(0.95)';
  setWhisperOwnsSlot(feedbackState.avatarContainer, false);
  if (feedbackState.statusWhisperTimeout) {
    clearTimeout(feedbackState.statusWhisperTimeout);
    feedbackState.statusWhisperTimeout = null;
  }

  trackedTimeout(() => {
    feedbackState.lastWhisperMessage = null;
  }, 350);
}
