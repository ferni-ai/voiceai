/**
 * Dev Panel Narrative Stats, Soul & Avatar Lamp Handlers
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';
import { getJourney, getSessionStats } from '../../../narrative/index.js';
import { avatarLamp } from '../../avatar-lamp.ui.js';
import { celebrationBurst, empathyPulse, showFirstLaunchExperience } from '../../soul.ui.js';
import { log, trackedTimeout } from '../state.js';

export function updateNarrativeStats(): void {
  try {
    const stats = getSessionStats();
    const journey = getJourney();

    const sessionsEl = document.getElementById('narrative-sessions');
    const streakEl = document.getElementById('narrative-streak');
    const turnsEl = document.getElementById('narrative-turns');
    const speakingEl = document.getElementById('narrative-speaking');

    if (sessionsEl) sessionsEl.textContent = journey.totalSessions.toString();
    if (streakEl) streakEl.textContent = journey.currentStreak.toString();
    if (turnsEl) turnsEl.textContent = stats.turns.toString();
    if (speakingEl) {
      if (stats.isFerniSpeaking) {
        speakingEl.textContent = 'Ferni';
      } else if (stats.isUserSpeaking) {
        speakingEl.textContent = 'User';
      } else {
        speakingEl.textContent = '—';
      }
    }
  } catch (error) {
    log.debug('Could not update narrative stats:', error);
  }
}

export function triggerSoulAction(action: string): void {
  switch (action) {
    case 'awakening':
      void showFirstLaunchExperience();
      log.info('Triggered awakening experience');
      break;
    case 'celebrate':
      void celebrationBurst();
      log.info('Triggered celebration');
      break;
    case 'empathy':
      void empathyPulse();
      log.info('Triggered empathy pulse');
      break;
    case 'wink':
      triggerWink();
      break;
    case 'curious-tilt':
      triggerCuriousTilt();
      break;
    case 'secret-smile':
      triggerSecretSmile();
      break;
    case 'sleepy':
      triggerSleepy();
      break;
    default:
      log.warn({ action }, 'Unknown soul action');
  }
}

export function triggerLampAction(action: string): void {
  switch (action) {
    case 'bounce':
      avatarLamp.bounce(0.5, 1);
      log.info('Avatar Lamp: bounce');
      break;
    case 'bounce-big':
      avatarLamp.bounce(0.9, 3);
      log.info('Avatar Lamp: big bounce');
      break;
    case 'tilt-right':
      avatarLamp.tilt('right', 0.6);
      log.info('Avatar Lamp: tilt right');
      break;
    case 'tilt-left':
      avatarLamp.tilt('left', 0.5);
      log.info('Avatar Lamp: tilt left');
      break;
    case 'tilt-forward':
      avatarLamp.tilt('forward', 0.5);
      log.info('Avatar Lamp: lean forward');
      break;
    case 'perk-up':
      avatarLamp.perkUp();
      log.info('Avatar Lamp: perk up');
      break;
    case 'nod':
      avatarLamp.nod(2, 'normal');
      log.info('Avatar Lamp: nod');
      break;
    case 'nod-slow':
      avatarLamp.nod(1, 'slow');
      log.info('Avatar Lamp: slow nod');
      break;
    case 'shake':
      avatarLamp.shake(0.6);
      log.info('Avatar Lamp: shake');
      break;
    case 'shrink':
      avatarLamp.shrink(0.5);
      trackedTimeout(() => avatarLamp.unshrink(), 1500);
      log.info('Avatar Lamp: shrink');
      break;
    case 'breathing-start':
      avatarLamp.startBreathing();
      log.info('Avatar Lamp: breathing started');
      break;
    case 'breathing-stop':
      avatarLamp.stopBreathing();
      log.info('Avatar Lamp: breathing stopped');
      break;
    default:
      log.warn({ action }, 'Unknown lamp action');
  }
}

function triggerWink(): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');
  if (!avatar) return;

  avatar.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(0.95) scaleX(0.9)', offset: 0.2 },
      { transform: 'scale(1.02)', offset: 0.5 },
      { transform: 'scale(1)' },
    ],
    { duration: DURATION.MODERATE, easing: EASING.SPRING }
  );
  log.info('Triggered wink');
}

function triggerCuriousTilt(): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');
  if (!avatar) return;

  avatar.animate(
    [
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(-8deg) translateY(-2px)', offset: 0.3 },
      { transform: 'rotate(-8deg) translateY(-2px)', offset: 0.7 },
      { transform: 'rotate(0deg)' },
    ],
    { duration: DURATION.CELEBRATION, easing: EASING.EASE_IN_OUT }
  );
  log.info('Triggered curious tilt');
}

function triggerSecretSmile(): void {
  const avatarText = document.querySelector<HTMLElement>('#avatarText');
  if (!avatarText) return;

  avatarText.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.05) translateY(-2px)', offset: 0.3 },
      { transform: 'scale(1.05) translateY(-2px)', offset: 0.7 },
      { transform: 'scale(1)' },
    ],
    { duration: DURATION.DRAMATIC, easing: EASING.EASE_IN_OUT }
  );
  log.info('Triggered secret smile');
}

export function triggerSleepy(): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');
  const avatarText = document.querySelector<HTMLElement>('#avatarText');
  if (!avatar) return;

  avatar.animate(
    [
      { transform: 'scale(1) translateY(0)' },
      { transform: 'scale(0.98) translateY(3px)', offset: 0.3 },
      { transform: 'scale(1.02) translateY(-2px)', offset: 0.5 },
      { transform: 'scale(0.98) translateY(2px)', offset: 0.7 },
      { transform: 'scale(1) translateY(0)' },
    ],
    { duration: DURATION.GLACIAL, easing: EASING.EASE_IN_OUT }
  );

  if (avatarText) {
    avatarText.animate(
      [
        { transform: 'scaleY(1)' },
        { transform: 'scaleY(0.7)', offset: 0.3 },
        { transform: 'scaleY(1.1)', offset: 0.5 },
        { transform: 'scaleY(0.8)', offset: 0.7 },
        { transform: 'scaleY(1)' },
      ],
      { duration: DURATION.GLACIAL, easing: EASING.EASE_IN_OUT }
    );
  }
  log.info('Triggered sleepy');
}
