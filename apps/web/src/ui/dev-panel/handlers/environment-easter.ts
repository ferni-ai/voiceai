/**
 * Dev Panel Time Override, Accessibility, Easter Eggs, Confetti & State Inspector Handlers
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';
import { appState } from '../../../state/app.state.js';
import { presenceUI } from '../../presence.ui.js';
import { celebrationBurst } from '../../soul.ui.js';
import { log, trackedTimeout } from '../state.js';

let timeOverride: number | null = null;

export function setTimeOverride(time: string): void {
  switch (time) {
    case 'morning':
      timeOverride = 6;
      document.documentElement.setAttribute('data-time', 'morning');
      log.info('Time set to morning (6 AM)');
      break;
    case 'afternoon':
      timeOverride = 14;
      document.documentElement.setAttribute('data-time', 'afternoon');
      log.info('Time set to afternoon (2 PM)');
      break;
    case 'evening':
      timeOverride = 19;
      document.documentElement.setAttribute('data-time', 'evening');
      log.info('Time set to evening (7 PM)');
      break;
    case 'night':
      timeOverride = 23;
      document.documentElement.setAttribute('data-time', 'night');
      log.info('Time set to night (11 PM)');
      break;
    case 'reset':
      timeOverride = null;
      document.documentElement.removeAttribute('data-time');
      log.info('Time reset to real time');
      break;
    default:
      log.warn({ time }, 'Unknown time setting');
  }
}

export function getTimeOverride(): number | null {
  return timeOverride;
}

export function toggleA11ySetting(a11y: string): void {
  const root = document.documentElement;

  switch (a11y) {
    case 'reduce-motion': {
      const hasReducedMotion = root.classList.toggle('reduce-motion');
      log.info({ enabled: hasReducedMotion }, 'Toggled reduced motion');
      break;
    }
    case 'high-contrast': {
      const hasHighContrast = root.classList.toggle('high-contrast');
      log.info({ enabled: hasHighContrast }, 'Toggled high contrast');
      break;
    }
    case 'large-text': {
      const hasLargeText = root.classList.toggle('large-text');
      log.info({ enabled: hasLargeText }, 'Toggled large text');
      break;
    }
    default:
      log.warn({ a11y }, 'Unknown accessibility setting');
  }
}

export function triggerEasterEgg(easter: string): void {
  switch (easter) {
    case 'confetti':
      createConfetti(50);
      presenceUI.flashEmotion('excited', 2000);
      log.info('Triggered confetti');
      break;
    case 'fireworks':
      createConfetti(30);
      trackedTimeout(() => createConfetti(30), 200);
      trackedTimeout(() => createConfetti(30), 400);
      presenceUI.flashEmotion('excited', 3000);
      log.info('Triggered fireworks');
      break;
    case 'party': {
      createConfetti(100);
      void celebrationBurst();
      presenceUI.flashEmotion('excited', 5000);
      const avatar = document.querySelector<HTMLElement>('#coachAvatar');
      if (avatar) {
        avatar.animate(
          [
            { transform: 'rotate(0deg) scale(1)' },
            { transform: 'rotate(-10deg) scale(1.1)', offset: 0.1 },
            { transform: 'rotate(10deg) scale(1.1)', offset: 0.2 },
            { transform: 'rotate(-10deg) scale(1.1)', offset: 0.3 },
            { transform: 'rotate(10deg) scale(1.1)', offset: 0.4 },
            { transform: 'rotate(-5deg) scale(1.05)', offset: 0.5 },
            { transform: 'rotate(5deg) scale(1.05)', offset: 0.6 },
            { transform: 'rotate(-5deg) scale(1.05)', offset: 0.7 },
            { transform: 'rotate(5deg) scale(1.05)', offset: 0.8 },
            { transform: 'rotate(0deg) scale(1)' },
          ],
          { duration: DURATION.EPIC, easing: EASING.EASE_IN_OUT }
        );
      }
      log.info('PARTY MODE ACTIVATED!');
      break;
    }
    case 'zen': {
      presenceUI.setVoiceEmotion('calm');
      const avatarZen = document.querySelector<HTMLElement>('#coachAvatar');
      if (avatarZen) {
        avatarZen.animate(
          [
            { transform: 'scale(1)', filter: 'brightness(1)' },
            { transform: 'scale(1.02)', filter: 'brightness(1.05)', offset: 0.5 },
            { transform: 'scale(1)', filter: 'brightness(1)' },
          ],
          { duration: 4000, easing: EASING.EASE_IN_OUT, iterations: 3 }
        );
      }
      trackedTimeout(() => presenceUI.setVoiceEmotion('neutral'), 12000);
      log.info('Zen moment triggered');
      break;
    }
    default:
      log.warn({ easter }, 'Unknown easter egg');
  }
}

export function createConfetti(count: number): void {
  const tokenColors = [
    'var(--color-accent-primary)',
    'var(--color-semantic-success)',
    'var(--color-semantic-warning)',
    'var(--color-text-primary)',
    'var(--color-accent-hover)',
  ];

  for (let i = 0; i < count; i++) {
    const confetti = document.createElement('div');
    const color = tokenColors[Math.floor(Math.random() * tokenColors.length)] ?? tokenColors[0];
    const startX = Math.random() * window.innerWidth;
    const startY = -20;
    const endX = startX + (Math.random() - 0.5) * 400;
    const endY = window.innerHeight + 20;
    const rotation = Math.random() * 720 - 360;
    const size = Math.random() * 8 + 4;

    confetti.style.cssText = `
      position: fixed;
      left: ${startX}px;
      top: ${startY}px;
      width: ${size}px;
      height: ${size}px;
      background: ${color};
      border-radius: ${Math.random() > 0.5 ? '50%' : '2px'};
      pointer-events: none;
      z-index: var(--z-tooltip);
    `;
    document.body.appendChild(confetti);

    confetti.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        {
          transform: `translate(${endX - startX}px, ${endY}px) rotate(${rotation}deg)`,
          opacity: 0,
        },
      ],
      {
        duration: Math.random() * 2000 + 1500,
        easing: EASING.DECELERATE,
        fill: 'forwards',
      }
    );

    trackedTimeout(() => confetti.remove(), 4000);
  }
}

export function handleStateAction(action: string): void {
  switch (action) {
    case 'toggle-mute': {
      const currentMuted = appState.getState().isMuted;
      appState.set('isMuted', !currentMuted);
      updateStateDisplay();
      log.info({ muted: !currentMuted }, 'Toggled mute state');
      break;
    }
    case 'refresh':
      updateStateDisplay();
      log.info('Refreshed state display');
      break;
    default:
      log.warn({ action }, 'Unknown state action');
  }
}

function updateStateDisplay(): void {
  const state = appState.getState();
  const connectionEl = document.getElementById('state-connection');
  const personaEl = document.getElementById('state-persona');
  const mutedEl = document.getElementById('state-muted');
  const usernameEl = document.getElementById('state-username');

  if (connectionEl) connectionEl.textContent = state.connection;
  if (personaEl) personaEl.textContent = state.activePersona?.id ?? 'ferni';
  if (mutedEl) mutedEl.textContent = state.isMuted ? 'Yes' : 'No';
  if (usernameEl) usernameEl.textContent = state.userName || '(none)';
}
