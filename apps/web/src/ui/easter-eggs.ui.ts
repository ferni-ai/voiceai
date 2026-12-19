/**
 * Easter Eggs UI - Hidden delights and surprises
 *
 * Thin facade orchestrating easter-egg triggers, achievements, gestures,
 * quirks, and verbatim styles delegated to ./easter-eggs/.
 *
 * @module easter-eggs.ui
 */

import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { AchievementsController } from './easter-eggs/achievements.js';
import { CanvasAndDanceController } from './easter-eggs/canvas-and-dance.js';
import { EyePokeController } from './easter-eggs/eye-poke.js';
import { MotionAndTiltController } from './easter-eggs/motion-and-tilt.js';
import { QuirksAndSleepController } from './easter-eggs/quirks-and-sleep.js';
import { SecretTriggersController } from './easter-eggs/secret-triggers.js';
import { SpeechAndIdleController } from './easter-eggs/speech-and-idle.js';
import { TouchGesturesController } from './easter-eggs/touch-gestures.js';
import type { Achievement, EasterEggsCssTokens } from './easter-eggs/types.js';

const EASTER_EGGS_CSS_TOKENS: EasterEggsCssTokens = {
  matrixBg: 'rgba(0, 0, 0, 0.05)',
  matrixFg: '#0f0',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaSecondary: 'var(--persona-secondary, #3d5a35)',
  eyeWhite: '#ffffff',
  eyeIris: '#5a8060',
  eyePupil: '#2c2520',
  achievementShadow: '0 8px 32px rgba(0,0,0,0.2)',
  lidDuration: '150ms',
  pettingDuration: '1.5s',
  fs24: '24px',
  fs28: '28px',
  fs14: '14px',
  fs12: '12px',
};

const { trackedTimeout } = createTimeoutTracker();

const achievementsController = new AchievementsController(EASTER_EGGS_CSS_TOKENS, trackedTimeout);
const canvasAndDance = new CanvasAndDanceController(EASTER_EGGS_CSS_TOKENS, trackedTimeout);
const secretTriggers = new SecretTriggersController({
  canvasAndDance,
  trackedTimeout,
  unlockAchievement: (id) => achievementsController.unlock(id),
});
const eyePoke = new EyePokeController({
  tokens: EASTER_EGGS_CSS_TOKENS,
  trackedTimeout,
  unlockAchievement: (id) => achievementsController.unlock(id),
});
const quirksAndSleep = new QuirksAndSleepController(trackedTimeout);
const speechAndIdle = new SpeechAndIdleController();
const touchGestures = new TouchGesturesController({
  tokens: EASTER_EGGS_CSS_TOKENS,
  trackedTimeout,
  unlockAchievement: (id) => achievementsController.unlock(id),
  recordActivity: () => speechAndIdle.recordActivity(),
  isEyePokeActive: () => eyePoke.isActive(),
});
const motionAndTilt = new MotionAndTiltController({
  onShake: () => secretTriggers.triggerShakeSurprise(),
  unlockAchievement: (id) => achievementsController.unlock(id),
  isAchievementUnlocked: (id) => achievementsController.isUnlocked(id),
  recordActivity: () => speechAndIdle.recordActivity(),
});

export function initEasterEggsUI(): void {
  canvasAndDance.cleanupOrphanedElements();
  achievementsController.load();

  document.addEventListener('keydown', secretTriggers.handleKeyDown);

  const avatar = document.getElementById('coachAvatar');
  const avatarContainer = document.querySelector('.avatar-container');
  avatar?.addEventListener('click', secretTriggers.handleAvatarClick);
  avatar?.addEventListener('click', eyePoke.handleEyeClick);

  touchGestures.attach(avatarContainer);
  quirksAndSleep.start();
  speechAndIdle.attach();
  motionAndTilt.attach();
}

export function getAchievements(): Achievement[] {
  return achievementsController.getAll();
}

export function getUnlockedCount(): number {
  return achievementsController.getUnlockedCount();
}

export function triggerLaughterEcho(): void {
  speechAndIdle.triggerLaughterEcho();
}

export function triggerSighEmpathy(): void {
  speechAndIdle.triggerSighEmpathy();
}

export function dispose(): void {
  document.removeEventListener('keydown', secretTriggers.handleKeyDown);

  const avatar = document.getElementById('coachAvatar');
  const avatarContainer = document.querySelector('.avatar-container');

  avatar?.removeEventListener('click', secretTriggers.handleAvatarClick);
  avatar?.removeEventListener('click', eyePoke.handleEyeClick);

  touchGestures.dispose(avatarContainer);
  speechAndIdle.dispose();
  motionAndTilt.dispose();
  secretTriggers.dispose();
  quirksAndSleep.dispose();
  eyePoke.dispose();
}

export const easterEggsUI = {
  init: initEasterEggsUI,
  dispose,
  getAchievements,
  getUnlockedCount,
  triggerDanceParty: () => canvasAndDance.startDanceParty(),
  stopDanceParty: () => canvasAndDance.stopDanceParty(),
  // Emotional reactions - can be triggered from audio analysis
  triggerLaughterEcho,
  triggerSighEmpathy,
  triggerThankYouBeam: () => speechAndIdle.triggerThankYouBeam(),
  // Manual triggers for testing
  triggerKonamiCode: () => secretTriggers.triggerKonamiCode(),
  triggerSleepyBehavior: () => quirksAndSleep.triggerSleepyBehavior(),
};
