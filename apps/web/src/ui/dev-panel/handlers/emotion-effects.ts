/**
 * Dev Panel Emotion System & Ripple/Burst Effect Handlers
 */

import type { VoiceEmotion } from '@design-system/tokens';
import { DURATION, EASING } from '../../../config/animation-constants.js';
import { avatarFeedback } from '../../avatar-feedback.ui.js';
import { presenceUI } from '../../presence.ui.js';
import { celebrationBurst } from '../../soul.ui.js';
import { log, trackedTimeout } from '../state.js';

const EMOTION_MAP: Record<string, VoiceEmotion> = {
  neutral: 'neutral',
  happy: 'happy',
  excited: 'excited',
  calm: 'calm',
  thinking: 'thoughtful',
  thoughtful: 'thoughtful',
  curious: 'thoughtful',
  sad: 'empathetic',
  empathetic: 'empathetic',
  frustrated: 'serious',
  serious: 'serious',
  anxious: 'anxious',
  encouraging: 'encouraging',
};

export function triggerEmotion(emotion: string): void {
  const mappedEmotion = EMOTION_MAP[emotion] ?? 'neutral';
  presenceUI.setVoiceEmotion(mappedEmotion);
  log.info({ emotion, mapped: mappedEmotion }, 'Set Ferni emotion');
}

export function triggerReaction(reaction: string): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');

  switch (reaction) {
    case 'nod':
      presenceUI.nod();
      log.info('Nod triggered');
      break;
    case 'shake':
      presenceUI.shake();
      log.info('Shake triggered');
      break;
    case 'bounce':
      presenceUI.bounce();
      log.info('Bounce triggered');
      break;
    case 'pulse':
      presenceUI.pulse();
      log.info('Pulse triggered');
      break;
    case 'celebrate':
      presenceUI.flashEmotion('excited', 2000);
      presenceUI.bounce();
      void celebrationBurst();
      avatar?.animate(
        [
          { transform: 'scale(1) rotate(0deg)' },
          { transform: 'scale(1.1) rotate(-5deg)', offset: 0.25 },
          { transform: 'scale(1.1) rotate(5deg)', offset: 0.5 },
          { transform: 'scale(1.05) rotate(-3deg)', offset: 0.75 },
          { transform: 'scale(1) rotate(0deg)' },
        ],
        { duration: DURATION.CELEBRATION, easing: EASING.SPRING }
      );
      log.info('Celebrate triggered');
      break;
    case 'happy':
    case 'curious':
    case 'empathy':
    case 'laugh':
    case 'surprise':
      avatarFeedback.react(reaction);
      log.info({ reaction }, 'Fun reaction triggered');
      break;
    default:
      log.warn({ reaction }, 'Unknown reaction');
  }
}

export function triggerFlashEmotion(emotion: string): void {
  const mappedEmotion = EMOTION_MAP[emotion] ?? 'neutral';
  presenceUI.flashEmotion(mappedEmotion, 2000);
  log.info({ emotion, mapped: mappedEmotion }, 'Flashed Ferni emotion (2s)');
}

export function triggerRippleEffect(ripple: string): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');
  if (!avatar) return;

  const rect = avatar.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;

  switch (ripple) {
    case 'single':
      createRipple(centerX, centerY, 1);
      log.info('Single ripple triggered');
      break;
    case 'multi':
      createRipple(centerX, centerY, 3, 150);
      log.info('Multi ripple triggered');
      break;
    case 'burst':
      void celebrationBurst();
      presenceUI.flashEmotion('excited', 1500);
      log.info('Burst triggered');
      break;
    case 'big':
      void celebrationBurst();
      presenceUI.flashEmotion('excited', 2500);
      createRipple(centerX, centerY, 5, 100);
      avatar.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.15)', offset: 0.3 },
          { transform: 'scale(1)' },
        ],
        { duration: 600, easing: EASING.SPRING }
      );
      trackedTimeout(() => void celebrationBurst(), 300);
      log.info('BIG celebration triggered');
      break;
    default:
      log.warn({ ripple }, 'Unknown ripple effect');
  }
}

export function createRipple(x: number, y: number, count = 1, delay = 0): void {
  for (let i = 0; i < count; i++) {
    trackedTimeout(() => {
      const ripple = document.createElement('div');
      ripple.style.cssText = `
        position: fixed;
        left: ${x}px;
        top: ${y}px;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        border: 2px solid var(--color-accent-primary);
        background: transparent;
        transform: translate(-50%, -50%);
        pointer-events: none;
        z-index: var(--z-tooltip);
      `;
      document.body.appendChild(ripple);

      ripple.animate(
        [
          { width: '10px', height: '10px', opacity: 0.8, borderWidth: '2px' },
          { width: 'min(200px, 100%)', height: '200px', opacity: 0, borderWidth: '1px' },
        ],
        { duration: DURATION.CELEBRATION, easing: EASING.EASE_OUT, fill: 'forwards' }
      );

      trackedTimeout(() => ripple.remove(), 850);
    }, i * delay);
  }
}
