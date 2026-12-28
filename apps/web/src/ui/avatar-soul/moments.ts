/**
 * Avatar Soul Expressive Moments (Spark, Pulse, Growth, Protective, Warmth, Cameo)
 *
 * @module avatar-soul/moments
 */

import { soulStatsService } from '../../services/soul-stats.service.js';
import { gsap } from '../../utils/gsap-setup.js';
import { createLogger } from '../../utils/logger.js';
import { avatarMotionAllowed } from '../avatar-motion/motion-allowed.js';
import { leanBack, leanCloser } from '../avatar-motion/protective-lean.js';
import { crisisAffectAllows } from '../face/crisis-face-hold.js';
import { flashShimmer, setPupilDilation } from './gaze-pupil.js';
import { setExpressionWithAnticipation, setGlowBleed } from './glow-energy.js';
import { GLOW_COLORS, SOUL_TIMING, soulDom, soulState, trackedTimeout } from './state.js';

const log = createLogger('AvatarSoul');

/** Trigger a warmth bloom effect during moments of connection or care. */
export function triggerWarmthBloom(intensity: number = 1, color?: string): void {
  if (!soulDom.warmthBloomElement || soulState.reducedMotion) return;

  soulDom.warmthBloomElement.classList.remove('active');
  soulDom.warmthBloomElement.style.transform = `translate(-50%, -50%) scale(${0.95 * intensity})`;
  void soulDom.warmthBloomElement.offsetWidth;
  soulDom.warmthBloomElement.classList.add('active');
  soulStatsService.recordWarmthBloom();

  trackedTimeout(() => {
    soulDom.warmthBloomElement?.classList.remove('active');
  }, 1500);

  log.debug('Warmth bloom triggered', { intensity, color });
}

/** Trigger the golden memory spark when recognizing shared history. */
export function triggerMemorySpark(): void {
  if (!soulDom.memorySparkElement || soulState.reducedMotion || !crisisAffectAllows('sparkle')) {
    return;
  }

  const sparkCore = soulDom.memorySparkElement.querySelector<HTMLElement>('.spark-core');
  const sparkRing = soulDom.memorySparkElement.querySelector<HTMLElement>('.spark-ring');
  const particles = soulDom.memorySparkElement.querySelectorAll('.spark-particle');
  if (!sparkCore || !sparkRing) return;

  gsap
    .timeline()
    .set(soulDom.memorySparkElement, { display: 'block' })
    .fromTo(
      sparkCore,
      { scale: 0, opacity: 0 },
      {
        scale: 1.2,
        opacity: 1,
        duration: SOUL_TIMING.MEMORY_SPARK_DURATION / 1000 / 2,
        ease: 'back.out(2)',
      }
    )
    .fromTo(
      sparkRing,
      { scale: 0.5, opacity: 0 },
      {
        scale: 2,
        opacity: 0.8,
        duration: SOUL_TIMING.MEMORY_SPARK_DURATION / 1000,
        ease: 'power2.out',
      },
      '<0.05'
    )
    .to(
      particles,
      { scale: 1, opacity: 1, duration: 0.15, stagger: 0.03, ease: 'back.out(2)' },
      '<'
    )
    .to(particles, {
      x: (i: number) => Math.cos((i * Math.PI) / 3) * 40,
      y: (i: number) => Math.sin((i * Math.PI) / 3) * 40,
      opacity: 0,
      duration: SOUL_TIMING.MEMORY_SPARK_FADE / 1000,
      stagger: 0.02,
      ease: 'power2.in',
    })
    .to(
      [sparkCore, sparkRing],
      {
        scale: 0.5,
        opacity: 0,
        duration: SOUL_TIMING.MEMORY_SPARK_FADE / 1000,
        ease: 'power2.in',
      },
      '<'
    )
    .set(soulDom.memorySparkElement, { display: 'none' });

  flashShimmer(1.2);
  setPupilDilation('DILATED', 'fast');
  trackedTimeout(() => setPupilDilation('INTERESTED', 'slow'), 400);
  soulStatsService.recordMemorySpark();
  log.debug('Memory spark triggered');
}

/** Start the comfort pulse effect - warm radiating rings during heavy moments. */
export function startComfortPulse(): void {
  if (!soulDom.comfortPulseElement || soulState.comfortPulseActive || soulState.reducedMotion) {
    return;
  }
  if (!avatarMotionAllowed('comfortPulse')) return;

  soulState.comfortPulseActive = true;
  const pulseRings = soulDom.comfortPulseElement.querySelectorAll('.pulse-ring');
  gsap.set(soulDom.comfortPulseElement, { display: 'block' });

  pulseRings.forEach((ring, i) => {
    gsap
      .timeline({ repeat: -1, delay: i * 0.8 })
      .fromTo(
        ring,
        { scale: 0.8, opacity: 0 },
        {
          scale: 2.5,
          opacity: 0.5,
          duration: SOUL_TIMING.COMFORT_PULSE_DURATION / 1000,
          ease: 'power1.out',
        }
      )
      .to(ring, {
        scale: 3.5,
        opacity: 0,
        duration: SOUL_TIMING.COMFORT_PULSE_DURATION / 1000,
        ease: 'power2.in',
      });
  });

  setGlowBleed(0.4, GLOW_COLORS.PROTECTIVE);
  soulStatsService.recordComfortPulse();
  log.debug('Comfort pulse started');
}

/** Stop the comfort pulse effect. */
export function stopComfortPulse(): void {
  if (!soulDom.comfortPulseElement || !soulState.comfortPulseActive) return;

  soulState.comfortPulseActive = false;
  const el = soulDom.comfortPulseElement;
  gsap.killTweensOf(el.querySelectorAll('.pulse-ring'));

  gsap.to(el, {
    opacity: 0,
    duration: 0.5,
    onComplete: () => {
      gsap.set(el, { display: 'none', opacity: 1 });
    },
  });

  setGlowBleed(0.1);
  log.debug('Comfort pulse stopped');
}

/** Trigger the growth celebration effect when recognizing user progress. */
export function celebrateGrowth(): void {
  if (!soulDom.growthCelebrationElement || soulState.reducedMotion) return;

  const burst = soulDom.growthCelebrationElement.querySelector<HTMLElement>('.growth-burst');
  const ring = soulDom.growthCelebrationElement.querySelector<HTMLElement>('.growth-ring');
  const sparkles = soulDom.growthCelebrationElement.querySelectorAll('.growth-sparkle');
  if (!burst || !ring) return;

  gsap.set(soulDom.growthCelebrationElement, { display: 'block' });

  gsap
    .timeline()
    .fromTo(
      burst,
      { scale: 0, opacity: 0.8 },
      {
        scale: 3,
        opacity: 0,
        duration: SOUL_TIMING.GROWTH_CELEBRATION_DURATION / 1000,
        ease: 'power2.out',
      }
    )
    .fromTo(
      ring,
      { scale: 0.5, opacity: 0, borderWidth: '4px' },
      {
        scale: 2.5,
        opacity: 1,
        borderWidth: '1px',
        duration: (SOUL_TIMING.GROWTH_CELEBRATION_DURATION / 1000) * 0.8,
        ease: 'power2.out',
      },
      '<0.1'
    )
    .to(ring, {
      scale: 3,
      opacity: 0,
      duration: (SOUL_TIMING.GROWTH_CELEBRATION_DURATION / 1000) * 0.4,
      ease: 'power1.in',
    })
    .fromTo(
      sparkles,
      { scale: 0, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.2, stagger: 0.04, ease: 'back.out(3)' },
      '<-0.3'
    )
    .to(sparkles, {
      x: (i: number) => Math.cos((i * Math.PI) / 4) * 60,
      y: (i: number) => Math.sin((i * Math.PI) / 4) * 60,
      scale: 0.5,
      opacity: 0,
      duration: 0.6,
      stagger: 0.03,
      ease: 'power2.in',
    })
    .set(soulDom.growthCelebrationElement, { display: 'none' });

  setExpressionWithAnticipation('proud');
  setGlowBleed(0.7, GLOW_COLORS.WARM);
  trackedTimeout(() => setGlowBleed(0.2), 1500);
  soulStatsService.recordCelebrateGrowth();
  log.debug('Growth celebration triggered');
}

/** Enter protective mode when sensing distress. */
export function enterProtectiveMode(): void {
  if (soulState.protectiveMode || soulState.reducedMotion) return;

  soulState.protectiveMode = true;
  if (soulDom.avatarContainer) leanCloser(soulDom.avatarContainer);

  setGlowBleed(0.45, GLOW_COLORS.PROTECTIVE);
  setPupilDilation('CONNECTED', 'slow');
  startComfortPulse();
  soulStatsService.recordProtectiveMode();
  log.debug('Protective mode entered');
}

/** Exit protective mode. */
export function exitProtectiveMode(): void {
  if (!soulState.protectiveMode) return;

  soulState.protectiveMode = false;
  if (soulDom.avatarContainer) leanBack(soulDom.avatarContainer);

  stopComfortPulse();
  setGlowBleed(0.1);
  setPupilDilation('NEUTRAL', 'slow');
  log.debug('Protective mode exited');
}
