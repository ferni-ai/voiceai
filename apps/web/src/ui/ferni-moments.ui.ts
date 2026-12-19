/**
 * Ferni Moments UI - Pixar-Style Character Expressions
 *
 * Thin facade orchestrating character reaction moments and time-of-day
 * awareness while delegating icons, catalog, icon animations, avatar reactions,
 * and verbatim styles to ./ferni-moments/.
 *
 * @module ferni-moments.ui
 */

import { requestAttention } from '../services/attention-queue.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { avatarSidekicks } from './avatar-sidekicks.ui.js';
import { createMomentsCatalog } from './ferni-moments/catalog.js';
import { playIconMoment } from './ferni-moments/icon-animations.js';
import {
  getFerniMomentsStyles,
  playAuraMoment,
  playAvatarReaction,
} from './ferni-moments/reactions-and-styles.js';
import {
  getMomentsByCategory,
  MOMENT_CATEGORIES,
  type MomentCategory,
  type MomentType,
  type MomentVisualTokens,
} from './ferni-moments/types.js';

export { getMomentsByCategory, MOMENT_CATEGORIES };
export type { MomentCategory, MomentType };

const log = createLogger('FerniMoments');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const MOMENT_VISUAL_TOKENS: MomentVisualTokens = {
  warningAmber: 'var(--color-semantic-warning, #b8956a)',
  errorRose: 'var(--color-semantic-error, #a67a6a)',
  coffeeBrown: 'var(--color-text-secondary, #9a7b5a)',
  warmClay: 'var(--color-semantic-warning, #c4856a)',
  nightSlate: 'var(--color-text-muted, #5a6b8a)',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  avatarGlowFilter:
    'brightness(1.15) drop-shadow(0 0 20px var(--persona-glow, rgba(74, 103, 65, 0.5)))',
  avatarResetFilter: 'brightness(1) drop-shadow(0 0 0 transparent)',
  iconDropShadow: 'drop-shadow(0 2px 4px rgba(44, 37, 32, 0.15))',
  iconFilterTransition: 'filter 0.2s ease',
  auraGlow: 'var(--persona-glow, rgba(74, 103, 65, 0.25))',
  auraTint: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  reducedDisplay: 'none !important',
};

const MOMENTS = createMomentsCatalog(MOMENT_VISUAL_TOKENS);

let container: HTMLElement | null = null;
let isInitialized = false;
let timeCheckInterval: number | null = null;
let lastTimeCheck: string | null = null;

function injectStyles(): void {
  const styleId = 'ferni-moments-styles';
  if (document.getElementById(styleId)) return;

  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = getFerniMomentsStyles(MOMENT_VISUAL_TOKENS);
  document.head.appendChild(style);
}

function getTimeSlot(hour: number): string {
  if (hour >= 5 && hour < 10) return 'morning';
  if (hour >= 10 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'evening';
  if (hour >= 21 || hour < 2) return 'night';
  return 'lateNight';
}

function startTimeAwareness(): void {
  const checkTime = () => {
    const hour = new Date().getHours();
    const timeSlot = getTimeSlot(hour);

    if (timeSlot !== lastTimeCheck) {
      lastTimeCheck = timeSlot;
      if (timeSlot === 'morning' || timeSlot === 'evening' || timeSlot === 'lateNight') {
        trackedTimeout(() => {
          requestAttention('time-of-day', () => avatarSidekicks.timeOfDay());
        }, 2000);
      }
    }
  };

  checkTime();
  timeCheckInterval = window.setInterval(checkTime, 30 * 60 * 1000);
}

export function initFerniMoments(): void {
  if (isInitialized) return;

  injectStyles();
  startTimeAwareness();

  isInitialized = true;
  log.info('Ferni moments initialized');
}

function ensureContainer(): HTMLElement | null {
  if (container && document.body.contains(container)) {
    return container;
  }

  const avatar = document.querySelector('#coachAvatar, .coach-avatar, [data-avatar]');
  if (!avatar) {
    log.debug('Avatar not found for moments');
    return null;
  }

  container = document.createElement('div');
  container.id = 'ferni-moments';
  container.setAttribute('aria-hidden', 'true');

  const avatarRect = avatar.getBoundingClientRect();
  const size = Math.max(avatarRect.width, avatarRect.height) * 2;

  container.style.cssText = `
    position: fixed;
    top: ${avatarRect.top + avatarRect.height / 2 - size / 2}px;
    left: ${avatarRect.left + avatarRect.width / 2 - size / 2}px;
    width: ${size}px;
    height: ${size}px;
    pointer-events: none;
    z-index: var(--z-dropdown);
    display: flex;
    align-items: center;
    justify-content: center;
  `;

  document.body.appendChild(container);

  const updatePosition = () => {
    if (!container) return;
    const rect = avatar.getBoundingClientRect();
    const s = Math.max(rect.width, rect.height) * 2;
    container.style.top = `${rect.top + rect.height / 2 - s / 2}px`;
    container.style.left = `${rect.left + rect.width / 2 - s / 2}px`;
    container.style.width = `${s}px`;
    container.style.height = `${s}px`;
  };

  window.addEventListener('resize', updatePosition);

  return container;
}

export function playMoment(type: MomentType): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const config = MOMENTS[type];
  if (!config) {
    log.warn('Unknown moment type:', type);
    return;
  }

  const momentContainer = ensureContainer();
  if (!momentContainer) return;

  if (config.icon) {
    playIconMoment(momentContainer, config, MOMENT_VISUAL_TOKENS);
  } else {
    playAuraMoment(momentContainer, config);
  }

  if (config.avatarReaction) {
    playAvatarReaction(config.avatarReaction, config.duration, MOMENT_VISUAL_TOKENS);
  }

  log.debug('Moment played:', type);
}

export function playCelebration(intensity: 'small' | 'medium' | 'big' = 'medium'): void {
  playMoment('celebration');

  if (intensity === 'medium' || intensity === 'big') {
    trackedTimeout(() => playMoment('sparkle'), 500);
  }

  if (intensity === 'big') {
    trackedTimeout(() => playMoment('hearts'), 1000);
    trackedTimeout(() => playMoment('trophy'), 1500);
  }
}

export function getTimeOfDayMoment(): MomentType | null {
  const hour = new Date().getHours();

  if (hour >= 5 && hour < 10) return 'coffee';
  if (hour >= 10 && hour < 17) return 'sunshine';
  if (hour >= 17 && hour < 21) return 'cozy';
  if (hour >= 21 || hour < 2) return 'moonlight';
  if (hour >= 2 && hour < 5) return 'sleepy';

  return null;
}

export function playTimeOfDayMoment(): void {
  const moment = getTimeOfDayMoment();
  if (moment) {
    playMoment(moment);
  }
}

export function reactToTemperature(tempF: number): void {
  if (tempF < 40) {
    playMoment('shiver');
  } else if (tempF > 85) {
    playMoment('fan');
  } else if (tempF >= 65 && tempF <= 75) {
    playMoment('sunshine');
  }
}

export function checkIfSleepy(): boolean {
  const hour = new Date().getHours();
  return hour >= 2 && hour < 6;
}

export function dispose(): void {
  if (timeCheckInterval) {
    clearInterval(timeCheckInterval);
    timeCheckInterval = null;
  }

  if (container?.parentNode) {
    container.parentNode.removeChild(container);
    container = null;
  }

  isInitialized = false;
}

export const ferniMoments = {
  init: initFerniMoments,
  play: playMoment,
  celebrate: playCelebration,
  timeOfDay: playTimeOfDayMoment,
  getTimeOfDayMoment,
  reactToTemperature,
  checkIfSleepy,
  categories: MOMENT_CATEGORIES,
  getByCategory: getMomentsByCategory,
  dispose,
};

export async function triggerMoment(type: MomentType): Promise<void> {
  playMoment(type);
  const config = MOMENTS[type];
  const duration = config?.duration || 1000;
  return new Promise((resolve) => trackedTimeout(resolve, duration));
}
