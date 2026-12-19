/**
 * Avatar Soul Gaze, Pupil & Shimmer Systems
 *
 * @module avatar-soul/gaze-pupil
 */

import { EASING } from '../../config/animation-constants.js';
import type { EmotionId } from '../../emotion/emotion-state.js';
import { gsap } from '../../utils/gsap-setup.js';
import { createLogger } from '../../utils/logger.js';
import { avatarMotionAllowed } from '../avatar-motion/motion-allowed.js';
import {
  PHI,
  PUPIL_SIZES,
  SOUL_TIMING,
  soulDom,
  soulHandles,
  soulState,
  trackedTimeout,
} from './state.js';

const log = createLogger('AvatarSoul');

/**
 * Set the pupil dilation level.
 * Kept for API compatibility; currently a no-op when pupilElement is null.
 */
export function setPupilDilation(
  level: keyof typeof PUPIL_SIZES,
  speed: 'fast' | 'slow' = 'slow'
): void {
  if (!soulDom.pupilElement || soulState.reducedMotion) return;

  const targetSize = PUPIL_SIZES[level];
  soulState.pupil.targetSize = targetSize;
  soulState.pupil.dilationSpeed =
    speed === 'fast' ? SOUL_TIMING.PUPIL_DILATION_FAST : SOUL_TIMING.PUPIL_DILATION_SLOW;

  soulHandles.pupilTimeline?.kill();
  const tl = gsap.timeline();
  soulHandles.pupilTimeline = tl;

  const anticipationScale = targetSize > soulState.pupil.size ? 0.95 : 1.05;

  tl.to(soulDom.pupilElement, {
    scale: anticipationScale,
    duration: (soulState.pupil.dilationSpeed * 0.2) / 1000,
    ease: 'power2.in',
  })
    .to(soulDom.pupilElement, {
      scale: targetSize * 1.05,
      duration: (soulState.pupil.dilationSpeed * 0.5) / 1000,
      ease: 'power2.out',
    })
    .to(soulDom.pupilElement, {
      scale: targetSize,
      duration: (soulState.pupil.dilationSpeed * 0.3) / 1000,
      ease: 'elastic.out(1, 0.5)',
    });

  soulState.pupil.size = targetSize;
  log.debug('Pupil dilation:', level, targetSize);
}

/** Respond to emotional content with appropriate pupil response. */
export function pupilRespondToEmotion(emotion: EmotionId, intensity: number = 0.7): void {
  const emotionToPupil: Record<string, keyof typeof PUPIL_SIZES> = {
    neutral: 'NEUTRAL',
    happy: 'INTERESTED',
    excited: 'DILATED',
    curious: 'INTERESTED',
    thinking: 'CONTRACTED',
    calm: 'NEUTRAL',
    sad: 'NEUTRAL',
    frustrated: 'CONTRACTED',
    listening: 'INTERESTED',
    contemplative: 'CONTRACTED',
    warm: 'CONNECTED',
    proud: 'DILATED',
    celebrating: 'DILATED',
    attentive: 'INTERESTED',
    empathetic: 'CONNECTED',
    recognizing: 'DILATED',
    remembering: 'INTERESTED',
  };

  const pupilLevel = emotionToPupil[emotion] || 'NEUTRAL';
  setPupilDilation(pupilLevel, intensity > 0.7 ? 'fast' : 'slow');
}

/** Perform a micro-saccade - tiny natural eye movement. */
function performSaccade(): void {
  if (!soulDom.avatarElement || soulState.reducedMotion) return;

  const offsetX = (Math.random() - 0.5) * 3;
  const offsetY = (Math.random() - 0.5) * 2;
  const target = soulDom.avatarElement;

  gsap.to(target, {
    x: offsetX,
    y: offsetY,
    duration: SOUL_TIMING.SACCADE_DURATION / 1000,
    ease: 'power2.out',
    onComplete: () => {
      gsap.to(target, {
        x: 0,
        y: 0,
        duration: 0.15,
        ease: 'power1.out',
        delay: 0.1 + Math.random() * 0.2,
      });
    },
  });

  soulState.gaze.lastSaccade = Date.now();
}

/** Start the saccade timer for natural micro-eye-movements. */
export function startSaccadeTimer(): void {
  if (soulState.reducedMotion) return;

  const scheduleSaccade = () => {
    const interval =
      SOUL_TIMING.SACCADE_MIN_INTERVAL +
      Math.random() * (SOUL_TIMING.SACCADE_MAX_INTERVAL - SOUL_TIMING.SACCADE_MIN_INTERVAL);

    soulState.gaze.saccadeTimer = trackedTimeout(() => {
      if (!soulState.gaze.isThinking && avatarMotionAllowed('gazeShift')) performSaccade();
      scheduleSaccade();
    }, interval);
  };

  scheduleSaccade();
}

/** Glance away when thinking. */
export function glanceAway(duration: number = SOUL_TIMING.GLANCE_AWAY_DURATION): void {
  if (!soulDom.avatarElement || soulState.reducedMotion) return;

  soulState.gaze.isThinking = true;

  const direction = Math.random() > 0.5 ? 1 : -1;
  const glanceX = direction * (6 + Math.random() * 4);
  const glanceY = -(4 + Math.random() * 3);

  soulHandles.gazeTimeline?.kill();
  const gTl = gsap.timeline({
    onComplete: () => {
      soulState.gaze.isThinking = false;
    },
  });
  soulHandles.gazeTimeline = gTl;

  gTl
    .to(soulDom.avatarElement, { x: -direction * 1, duration: 0.08, ease: 'power2.in' })
    .to(soulDom.avatarElement, {
      x: glanceX,
      y: glanceY,
      rotation: direction * 2,
      duration: 0.15,
      ease: 'power2.out',
    })
    .to({}, { duration: duration / 1000 })
    .to(soulDom.avatarElement, {
      x: -direction * 1.5,
      y: 0.5,
      rotation: -direction * 0.5,
      duration: SOUL_TIMING.RETURN_GAZE_DURATION / 1000,
      ease: 'power2.out',
    })
    .to(soulDom.avatarElement, {
      x: 0,
      y: 0,
      rotation: 0,
      duration: 0.2,
      ease: 'elastic.out(1, 0.7)',
    });

  log.debug('Glance away performed');
}

/** Follow a point with the gaze. */
export function gazeAt(targetX: number, targetY: number, intensity: number = 0.5): void {
  if (!soulDom.avatarElement || soulState.reducedMotion) return;

  const maxOffset = 6;
  const offsetX = targetX * maxOffset * intensity;
  const offsetY = targetY * maxOffset * intensity;

  gsap.to(soulDom.avatarElement, {
    x: offsetX,
    y: offsetY,
    duration: 0.3,
    ease: EASING.GENTLE,
  });

  soulState.gaze.x = offsetX;
  soulState.gaze.y = offsetY;
}

/** Start the iris shimmer animation loop. */
export function startShimmerAnimation(): void {
  if (!soulDom.irisShimmerElement || soulState.reducedMotion) return;

  const primaryHighlight = soulDom.irisShimmerElement.querySelector<HTMLElement>(
    '.shimmer-highlight.primary'
  );
  const secondaryHighlight = soulDom.irisShimmerElement.querySelector<HTMLElement>(
    '.shimmer-highlight.secondary'
  );
  if (!primaryHighlight || !secondaryHighlight) return;

  gsap.to(primaryHighlight, {
    rotation: 360,
    duration: SOUL_TIMING.SHIMMER_CYCLE / 1000,
    repeat: -1,
    ease: 'none',
  });

  gsap.to(secondaryHighlight, {
    rotation: -360,
    duration: (SOUL_TIMING.SHIMMER_CYCLE * PHI) / 1000,
    repeat: -1,
    ease: 'none',
  });

  gsap.to(soulDom.irisShimmerElement, {
    '--shimmer-intensity': 0.8,
    duration: 2,
    repeat: -1,
    yoyo: true,
    ease: 'sine.inOut',
  });
}

/** Flash the shimmer for emphasis. */
export function flashShimmer(intensity: number = 1): void {
  if (!soulDom.irisShimmerElement || soulState.reducedMotion) return;

  gsap
    .timeline()
    .to(soulDom.irisShimmerElement, {
      '--shimmer-intensity': intensity,
      duration: 0.1,
      ease: 'power2.out',
    })
    .to(soulDom.irisShimmerElement, {
      '--shimmer-intensity': soulState.shimmer.intensity,
      duration: 0.4,
      ease: 'power2.in',
    });
}
