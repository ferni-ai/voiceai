/**
 * Avatar Soul Lifecycle, Event Listeners & Style Injection
 *
 * @module avatar-soul/lifecycle
 */

import type { EmotionId } from '../../emotion/emotion-state.js';
import { gsap } from '../../utils/gsap-setup.js';
import { createLogger } from '../../utils/logger.js';
import { onThinkingTurns } from '../avatar-motion/thinking-glance.js';
import { onCrisisHoldStart } from '../face/crisis-face-hold.js';
import {
  cleanupOrphanedElements,
  createAnticipationRing,
  createComfortPulseEffect,
  createGlowBleedLayer,
  createGrainOverlay,
  createGrowthCelebration,
  createMemorySparkEffect,
  createWarmthBloom,
} from './elements.js';
import {
  flashShimmer,
  glanceAway,
  pupilRespondToEmotion,
  setPupilDilation,
  startSaccadeTimer,
  startShimmerAnimation,
} from './gaze-pupil.js';
import {
  glowRespondToEmotion,
  loadRelationshipState,
  setUserEnergy,
  updateEnergyMatching,
} from './glow-energy.js';
import {
  celebrateGrowth,
  enterProtectiveMode,
  exitProtectiveMode,
  stopComfortPulse,
  triggerMemorySpark,
} from './moments.js';
import {
  SOUL_TIMING,
  clearAllSoulTimeouts,
  soulDom,
  soulHandles,
  soulState,
  trackedTimeout,
} from './state.js';
import { getAvatarSoulBaseStyles } from './styles-base.js';
import { getAvatarSoulThemeStyles } from './styles-themes.js';

const log = createLogger('AvatarSoul');

function injectSoulStyles(grainBreathKeyframes: string): void {
  if (document.getElementById('avatar-soul-styles')) return;

  const style = document.createElement('style');
  style.id = 'avatar-soul-styles';
  style.textContent = `${getAvatarSoulBaseStyles(grainBreathKeyframes)}\n${getAvatarSoulThemeStyles()}`;
  document.head.appendChild(style);
  log.debug('Soul styles injected');
}

function startAnimationLoops(): void {
  startShimmerAnimation();
  soulHandles.energyMatchingInterval = setInterval(
    updateEnergyMatching,
    SOUL_TIMING.ENERGY_UPDATE_INTERVAL
  );
}

function setupEventListeners(): void {
  document.addEventListener('ferni:emotion-change', ((e: CustomEvent) => {
    const { emotion, intensity } = (e.detail || {}) as { emotion?: EmotionId; intensity?: number };
    if (emotion) {
      pupilRespondToEmotion(emotion, intensity);
      glowRespondToEmotion(emotion, intensity);
    }
  }) as EventListener);

  document.addEventListener('ferni:user-speech-start', () => {
    setPupilDilation('INTERESTED', 'fast');
  });

  document.addEventListener('ferni:user-speech-end', () => {
    if (!soulState.protectiveMode) {
      setPupilDilation('NEUTRAL', 'slow');
    }
  });

  document.addEventListener('ferni:voice-energy', ((e: CustomEvent) => {
    const energy = (e.detail as { energy?: unknown } | undefined)?.energy;
    if (typeof energy === 'number') {
      setUserEnergy(energy);
    }
  }) as EventListener);

  document.addEventListener('ferni:memory-callback', () => {
    triggerMemorySpark();
  });

  document.addEventListener('ferni:growth-recognized', () => {
    celebrateGrowth();
  });

  document.addEventListener('ferni:concern-detected', ((e: CustomEvent) => {
    const level = (e.detail as { level?: string } | undefined)?.level;
    if (level === 'moderate' || level === 'significant') {
      enterProtectiveMode();
    }
  }) as EventListener);

  document.addEventListener('ferni:concern-resolved', () => {
    exitProtectiveMode();
  });

  onThinkingTurns(
    () => {
      glanceAway();
      setPupilDilation('CONTRACTED', 'slow');
    },
    () => setPupilDilation('NEUTRAL', 'slow')
  );

  document.addEventListener('ferni:inside-joke', () => {
    triggerMemorySpark();
    flashShimmer(1.5);
  });

  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (e) => {
    soulState.reducedMotion = e.matches;
    if (e.matches) {
      gsap.globalTimeline.pause();
    } else {
      gsap.globalTimeline.resume();
    }
  });
}

/** Initialize the Avatar Soul system. */
export function initAvatarSoulWithKeyframes(grainBreathKeyframes: string): void {
  if (soulState.isInitialized) return;

  soulState.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  soulDom.avatarElement = document.getElementById('coachAvatar');
  soulDom.avatarContainer = document.querySelector('.avatar-container');

  if (!soulDom.avatarElement || !soulDom.avatarContainer) {
    log.warn('Avatar elements not found, deferring initialization');
    trackedTimeout(() => initAvatarSoulWithKeyframes(grainBreathKeyframes), 500);
    return;
  }

  cleanupOrphanedElements();
  createGlowBleedLayer();
  createGrainOverlay();
  createMemorySparkEffect();
  createComfortPulseEffect();
  soulDom.stopPulseOnHold ??= onCrisisHoldStart(stopComfortPulse);
  createAnticipationRing();
  createGrowthCelebration();
  createWarmthBloom();

  injectSoulStyles(grainBreathKeyframes);

  if (!soulState.reducedMotion) {
    startAnimationLoops();
    startSaccadeTimer();
  }

  setupEventListeners();
  loadRelationshipState();

  soulState.isInitialized = true;
  log.info('Avatar Soul initialized ✨');
}

/** Dispose the Avatar Soul system. */
export function disposeAvatarSoul(): void {
  clearAllSoulTimeouts();
  soulDom.stopPulseOnHold?.();
  soulDom.stopPulseOnHold = null;

  soulHandles.pupilTimeline?.kill();
  soulHandles.gazeTimeline?.kill();
  soulHandles.glowTimeline?.kill();

  if (soulState.gaze.saccadeTimer) {
    clearTimeout(soulState.gaze.saccadeTimer);
  }

  if (soulHandles.energyMatchingInterval) {
    clearInterval(soulHandles.energyMatchingInterval);
    soulHandles.energyMatchingInterval = null;
  }

  if (soulHandles.animationFrame) cancelAnimationFrame(soulHandles.animationFrame);
  if (soulHandles.shimmerFrame) cancelAnimationFrame(soulHandles.shimmerFrame);
  if (soulHandles.glowFrame) cancelAnimationFrame(soulHandles.glowFrame);

  cleanupOrphanedElements();
  soulState.isInitialized = false;
  log.info('Avatar Soul disposed');
}
