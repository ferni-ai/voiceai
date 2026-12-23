/**
 * Dev Panel Dramatic Animation & Ring/Aura Effect Handlers
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';
import { presenceUI } from '../../presence.ui.js';
import { log } from '../state.js';

let heartbeatInterval: ReturnType<typeof setInterval> | null = null;

export function triggerDramatic(dramatic: string): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');
  if (!avatar) return;

  switch (dramatic) {
    case 'bounce':
      avatar.animate(
        [
          { transform: 'scale(1, 1) translateY(0)' },
          { transform: 'scale(0.9, 1.1) translateY(-15px)', offset: 0.3 },
          { transform: 'scale(1.1, 0.9) translateY(5px)', offset: 0.5 },
          { transform: 'scale(0.95, 1.05) translateY(-5px)', offset: 0.7 },
          { transform: 'scale(1, 1) translateY(0)' },
        ],
        { duration: 600, easing: EASING.SPRING }
      );
      log.info('Dramatic bounce triggered');
      break;

    case 'wobble':
      presenceUI.flashEmotion('excited', 1500);
      avatar.animate(
        [
          { transform: 'rotate(0deg)' },
          { transform: 'rotate(-8deg)', offset: 0.1 },
          { transform: 'rotate(8deg)', offset: 0.2 },
          { transform: 'rotate(-8deg)', offset: 0.3 },
          { transform: 'rotate(8deg)', offset: 0.4 },
          { transform: 'rotate(-5deg)', offset: 0.5 },
          { transform: 'rotate(5deg)', offset: 0.6 },
          { transform: 'rotate(-3deg)', offset: 0.7 },
          { transform: 'rotate(3deg)', offset: 0.8 },
          { transform: 'rotate(0deg)' },
        ],
        { duration: DURATION.CELEBRATION, easing: EASING.EASE_OUT }
      );
      log.info('Excited wobble triggered');
      break;

    case 'shake':
      presenceUI.shake();
      presenceUI.flashEmotion('empathetic', 1500);
      log.info('Head shake triggered');
      break;

    case 'perky':
      presenceUI.flashEmotion('excited', 1500);
      avatar.animate(
        [
          { transform: 'scale(1) rotate(0deg) translateY(0)' },
          { transform: 'scale(1.1) rotate(-5deg) translateY(-8px)', offset: 0.3 },
          { transform: 'scale(1.05) rotate(-3deg) translateY(-4px)', offset: 0.6 },
          { transform: 'scale(1) rotate(0deg) translateY(0)' },
        ],
        { duration: DURATION.SLOWEST, easing: EASING.SPRING }
      );
      presenceUI.attentiveLean();
      log.info('Perky attention triggered');
      break;

    default:
      log.warn({ dramatic }, 'Unknown dramatic animation');
  }
}

export function triggerRingEffect(ring: string): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');
  const avatarRing = document.querySelector<HTMLElement>('.avatar-ring, .coach-ring');

  switch (ring) {
    case 'heartbeat-slow':
      if (heartbeatInterval) clearInterval(heartbeatInterval);
      heartbeatInterval = setInterval(() => {
        avatar?.animate(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(1.03)', offset: 0.15 },
            { transform: 'scale(1)', offset: 0.3 },
            { transform: 'scale(1.02)', offset: 0.45 },
            { transform: 'scale(1)' },
          ],
          { duration: DURATION.DRAMATIC, easing: EASING.EASE_OUT }
        );
      }, 1000);
      presenceUI.setVoiceEmotion('calm');
      log.info('Slow heartbeat started');
      break;

    case 'heartbeat-fast':
      if (heartbeatInterval) clearInterval(heartbeatInterval);
      heartbeatInterval = setInterval(() => {
        avatar?.animate(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(1.05)', offset: 0.2 },
            { transform: 'scale(1)', offset: 0.4 },
            { transform: 'scale(1.03)', offset: 0.6 },
            { transform: 'scale(1)' },
          ],
          { duration: DURATION.SLOWEST, easing: EASING.EASE_OUT }
        );
      }, 500);
      presenceUI.setVoiceEmotion('excited');
      log.info('Fast heartbeat started');
      break;

    case 'heartbeat-stop':
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }
      presenceUI.setVoiceEmotion('neutral');
      log.info('Heartbeat stopped');
      break;

    case 'aura':
      avatarRing?.animate(
        [
          { boxShadow: 'none' },
          { boxShadow: 'var(--shadow-glow)', offset: 0.5 },
          { boxShadow: 'none' },
        ],
        { duration: DURATION.GLACIAL, easing: EASING.EASE_IN_OUT }
      );
      avatar?.animate(
        [
          { filter: 'brightness(1)' },
          { filter: 'brightness(1.15)', offset: 0.5 },
          { filter: 'brightness(1)' },
        ],
        { duration: DURATION.GLACIAL, easing: EASING.EASE_IN_OUT }
      );
      log.info('Aura pulse triggered');
      break;

    default:
      log.warn({ ring }, 'Unknown ring effect');
  }
}
