/**
 * Dev Panel Waveform, Loading, Streaks, Ambient & Weather Handlers
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';
import {
  addVignette,
  initAmbientEffects,
  removeVignette,
  startAurora,
  startParticles,
  stopAurora,
  stopParticles,
} from '../../ambient-effects.ui.js';
import { avatarFeedback } from '../../avatar-feedback.ui.js';
import { presenceUI } from '../../presence.ui.js';
import { celebrationBurst } from '../../soul.ui.js';
import {
  getCurrentWeather,
  playSeasonalMoment,
  startWeather,
  stopWeather,
  type WeatherType,
} from '../../weather-effects.ui.js';
import { log, trackedTimeout } from '../state.js';
import { createConfetti } from './environment-easter.js';

let skeletonElements: HTMLElement[] = [];
let ambientEffectsInitialized = false;

const ambientStates: Record<string, boolean> = {
  particles: false,
  glow: false,
  aurora: false,
};

export function triggerWaveformState(waveform: string): void {
  switch (waveform) {
    case 'idle':
      presenceUI.setSpeaking(false);
      presenceUI.setListening(false);
      presenceUI.setSpeakingIntensity('whisper');
      log.info('Waveform: idle');
      break;
    case 'listening':
      presenceUI.setSpeaking(false);
      presenceUI.setListening(true);
      log.info('Waveform: listening');
      break;
    case 'speaking-low':
      presenceUI.setSpeaking(true);
      presenceUI.setListening(false);
      presenceUI.setSpeakingIntensity('whisper');
      log.info('Waveform: speaking low');
      break;
    case 'speaking-med':
      presenceUI.setSpeaking(true);
      presenceUI.setListening(false);
      presenceUI.setSpeakingIntensity('normal');
      log.info('Waveform: speaking medium');
      break;
    case 'speaking-high':
      presenceUI.setSpeaking(true);
      presenceUI.setListening(false);
      presenceUI.setSpeakingIntensity('exclamation');
      log.info('Waveform: speaking high');
      break;
    case 'thinking':
      presenceUI.setSpeaking(false);
      presenceUI.setListening(false);
      avatarFeedback.thinking();
      trackedTimeout(() => avatarFeedback.stopThinking(), 5000);
      log.info('Waveform: thinking (5s)');
      break;
    default:
      log.warn({ waveform }, 'Unknown waveform state');
  }
}

export function triggerLoadingState(loading: string): void {
  switch (loading) {
    case 'skeleton-avatar':
      showAvatarSkeleton();
      log.info('Showing avatar skeleton');
      break;
    case 'skeleton-team':
      showTeamSkeleton();
      log.info('Showing team skeleton');
      break;
    case 'spinner':
      showSpinner();
      log.info('Showing spinner');
      break;
    case 'clear':
      clearLoadingStates();
      log.info('Cleared all loading states');
      break;
    default:
      log.warn({ loading }, 'Unknown loading state');
  }
}

function showAvatarSkeleton(): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');
  if (!avatar) return;

  avatar.classList.add('skeleton-loading');
  avatar.style.setProperty('--skeleton-opacity', '0.7');

  trackedTimeout(() => {
    avatar.classList.remove('skeleton-loading');
    avatar.style.removeProperty('--skeleton-opacity');
  }, 3000);
}

function showTeamSkeleton(): void {
  const teamContainer = document.querySelector<HTMLElement>('.team-roster, .roster-container');
  if (!teamContainer) return;

  teamContainer.classList.add('skeleton-loading');
  trackedTimeout(() => teamContainer.classList.remove('skeleton-loading'), 3000);
}

function showSpinner(): void {
  const spinner = document.createElement('div');
  spinner.className = 'dev-spinner-overlay';
  spinner.innerHTML = `
    <div class="dev-spinner">
      <div class="dev-spinner-ring"></div>
      <span>Loading...</span>
    </div>
  `;
  document.body.appendChild(spinner);
  skeletonElements.push(spinner);

  trackedTimeout(() => {
    spinner.remove();
    skeletonElements = skeletonElements.filter((el) => el !== spinner);
  }, 3000);
}

function clearLoadingStates(): void {
  document.querySelectorAll('.skeleton-loading').forEach((el) => {
    el.classList.remove('skeleton-loading');
  });
  skeletonElements.forEach((el) => el.remove());
  skeletonElements = [];
}

export function triggerStreakCelebration(days: number): void {
  const intensityMap: Record<number, 'small' | 'medium' | 'large' | 'epic'> = {
    3: 'small',
    7: 'small',
    14: 'medium',
    30: 'medium',
    60: 'large',
    90: 'large',
    365: 'epic',
  };

  const intensity = intensityMap[days] ?? 'small';
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');

  window.dispatchEvent(
    new CustomEvent('ferni:streak-milestone', {
      detail: { days, intensity },
    })
  );

  switch (intensity) {
    case 'small':
      presenceUI.flashEmotion('happy', 1500);
      presenceUI.bounce();
      break;
    case 'medium':
      presenceUI.flashEmotion('excited', 2000);
      presenceUI.bounce();
      void celebrationBurst();
      break;
    case 'large':
      presenceUI.flashEmotion('excited', 3000);
      void celebrationBurst();
      createConfetti(50);
      avatar?.animate(
        [
          { transform: 'scale(1) rotate(0deg)' },
          { transform: 'scale(1.1) rotate(-5deg)', offset: 0.25 },
          { transform: 'scale(1.1) rotate(5deg)', offset: 0.5 },
          { transform: 'scale(1.05) rotate(-3deg)', offset: 0.75 },
          { transform: 'scale(1) rotate(0deg)' },
        ],
        { duration: DURATION.DRAMATIC, easing: EASING.SPRING }
      );
      break;
    case 'epic':
      presenceUI.flashEmotion('excited', 5000);
      void celebrationBurst();
      createConfetti(100);
      trackedTimeout(() => void celebrationBurst(), 300);
      trackedTimeout(() => createConfetti(50), 500);
      trackedTimeout(() => void celebrationBurst(), 800);
      avatar?.animate(
        [
          { transform: 'scale(1) rotate(0deg)', filter: 'brightness(1)' },
          { transform: 'scale(1.15) rotate(-10deg)', filter: 'brightness(1.2)', offset: 0.2 },
          { transform: 'scale(1.15) rotate(10deg)', filter: 'brightness(1.2)', offset: 0.4 },
          { transform: 'scale(1.2) rotate(-5deg)', filter: 'brightness(1.3)', offset: 0.6 },
          { transform: 'scale(1.2) rotate(5deg)', filter: 'brightness(1.3)', offset: 0.8 },
          { transform: 'scale(1) rotate(0deg)', filter: 'brightness(1)' },
        ],
        { duration: DURATION.EPIC, easing: EASING.SPRING }
      );
      break;
  }

  log.info({ days, intensity }, 'Triggered streak celebration');
}

function ensureAmbientEffectsInitialized(): void {
  if (!ambientEffectsInitialized) {
    initAmbientEffects();
    ambientEffectsInitialized = true;
  }
}

export function toggleAmbientEffect(effect: string): void {
  ensureAmbientEffectsInitialized();

  switch (effect) {
    case 'particles':
      ambientStates.particles = !ambientStates.particles;
      if (ambientStates.particles) {
        startParticles();
        log.info('Real particle system started');
      } else {
        stopParticles();
        log.info('Particle system stopped');
      }
      break;
    case 'glow':
      ambientStates.glow = !ambientStates.glow;
      if (ambientStates.glow) {
        addVignette();
        log.info('Vignette glow started');
      } else {
        removeVignette();
        log.info('Vignette glow stopped');
      }
      break;
    case 'aurora':
      ambientStates.aurora = !ambientStates.aurora;
      if (ambientStates.aurora) {
        startAurora();
        log.info('Aurora canvas effect started');
      } else {
        stopAurora();
        log.info('Aurora canvas effect stopped');
      }
      break;
    case 'off':
      if (ambientStates.particles) {
        stopParticles();
        ambientStates.particles = false;
      }
      if (ambientStates.glow) {
        removeVignette();
        ambientStates.glow = false;
      }
      if (ambientStates.aurora) {
        stopAurora();
        ambientStates.aurora = false;
      }
      log.info('All ambient effects off');
      break;
    default:
      log.warn({ effect }, 'Unknown ambient effect');
  }
}

export function toggleWeatherEffect(weather: WeatherType | 'moment'): void {
  if (weather === 'moment') {
    playSeasonalMoment();
    log.info('Playing seasonal moment');
    return;
  }

  if (weather === 'none' || getCurrentWeather() === weather) {
    stopWeather();
    log.info('Weather stopped');
  } else {
    startWeather(weather);
    log.info({ weather }, 'Weather started');
  }
}
