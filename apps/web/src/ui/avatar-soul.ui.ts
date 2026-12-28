/**
 * Avatar Soul - Pixar-Quality "Better Than Human" Animation System
 *
 * Public facade preserving 100% backward-compatible exports and CSS keyframe
 * invariants while delegating implementation to `apps/web/src/ui/avatar-soul/`.
 *
 * @module avatar-soul.ui
 */

import {
  flashShimmer,
  gazeAt,
  glanceAway,
  pupilRespondToEmotion,
  setPupilDilation,
} from './avatar-soul/gaze-pupil.js';
import {
  glowRespondToEmotion,
  playAnticipation,
  recordInteraction,
  setExpressionWithAnticipation,
  setGlowBleed,
  setUserEnergy,
} from './avatar-soul/glow-energy.js';
import { disposeAvatarSoul, initAvatarSoulWithKeyframes } from './avatar-soul/lifecycle.js';
import { setupCameoListeners, triggerCameoArrival, triggerCameoReturn } from './avatar-soul/cameo.js';
import {
  celebrateGrowth,
  enterProtectiveMode,
  exitProtectiveMode,
  startComfortPulse,
  stopComfortPulse,
  triggerMemorySpark,
  triggerWarmthBloom,
} from './avatar-soul/moments.js';
import { soulState } from './avatar-soul/state.js';

/** Kept here because idle-css-animations.test.ts verifies grainBreath animates opacity only. */
const GRAIN_BREATH_KEYFRAMES = `
    @keyframes grainBreath {
      0%, 100% { opacity: 0.04; }
      50% { opacity: 0.05; }
    }
`;

/** Initialize the Avatar Soul system. */
export function initAvatarSoul(): void {
  initAvatarSoulWithKeyframes(GRAIN_BREATH_KEYFRAMES);
}

export {
  celebrateGrowth,
  disposeAvatarSoul,
  enterProtectiveMode,
  exitProtectiveMode,
  flashShimmer,
  gazeAt,
  glanceAway,
  glowRespondToEmotion,
  playAnticipation,
  pupilRespondToEmotion,
  recordInteraction,
  setExpressionWithAnticipation,
  setGlowBleed,
  setPupilDilation,
  setUserEnergy,
  setupCameoListeners,
  startComfortPulse,
  stopComfortPulse,
  triggerCameoArrival,
  triggerCameoReturn,
  triggerMemorySpark,
  triggerWarmthBloom,
};

/**
 * Avatar Soul - The "Better Than Human" Animation System
 */
export const avatarSoul = {
  init: initAvatarSoul,
  dispose: disposeAvatarSoul,
  setPupilDilation,
  pupilRespondToEmotion,
  glanceAway,
  gazeAt,
  flashShimmer,
  setGlowBleed,
  glowRespondToEmotion,
  playAnticipation,
  setExpressionWithAnticipation,
  triggerMemorySpark,
  startComfortPulse,
  stopComfortPulse,
  setUserEnergy,
  recordInteraction,
  celebrateGrowth,
  enterProtectiveMode,
  exitProtectiveMode,
  triggerWarmthBloom,
  triggerCameoArrival,
  triggerCameoReturn,
  setupCameoListeners,
  getState: () => ({ ...soulState }),
};

if (typeof window !== 'undefined') {
  (window as unknown as { __avatarSoul: typeof avatarSoul }).__avatarSoul = avatarSoul;
}

export default avatarSoul;
