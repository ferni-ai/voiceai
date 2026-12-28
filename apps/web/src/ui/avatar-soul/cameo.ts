/**
 * Avatar Soul Cameo Arrival & Return Effects
 *
 * @module avatar-soul/cameo
 */

import { soulStatsService } from '../../services/soul-stats.service.js';
import { createLogger } from '../../utils/logger.js';
import { setPupilDilation } from './gaze-pupil.js';
import { playAnticipation, setExpressionWithAnticipation } from './glow-energy.js';
import { triggerMemorySpark, triggerWarmthBloom } from './moments.js';
import { GLOW_COLORS, soulState, trackedTimeout } from './state.js';

const log = createLogger('AvatarSoul');

/** Cameo arrival effect when a team member pops in. */
export function triggerCameoArrival(personaColor: string, isFirstCameo: boolean = false): void {
  if (soulState.reducedMotion) return;
  soulStatsService.recordCameoArrival();
  log.debug('Cameo arrival triggered', { personaColor, isFirstCameo });

  playAnticipation('curious');
  triggerWarmthBloom(0.9, personaColor);
  setPupilDilation('INTERESTED', 'fast');
  setExpressionWithAnticipation('curious');

  if (isFirstCameo) {
    trackedTimeout(() => {
      triggerMemorySpark();
    }, 300);
  }
}

/** Cameo return effect when returning to the host persona. */
export function triggerCameoReturn(): void {
  if (soulState.reducedMotion) return;
  log.debug('Cameo return triggered');

  triggerMemorySpark();
  triggerWarmthBloom(0.7, GLOW_COLORS.WARM);

  trackedTimeout(() => {
    setExpressionWithAnticipation('warm');
    setPupilDilation('NEUTRAL', 'slow');
  }, 200);
}

/** Set up listeners for cameo events from the cameo service. */
export function setupCameoListeners(): void {
  document.addEventListener('ferni:cameo-arrival', ((e: CustomEvent) => {
    const { personaColor, isFirstCameo } = (e.detail || {}) as {
      personaColor?: string;
      isFirstCameo?: boolean;
    };
    if (personaColor) {
      triggerCameoArrival(personaColor, isFirstCameo);
    }
  }) as EventListener);

  document.addEventListener('ferni:cameo-return', () => {
    triggerCameoReturn();
  });

  log.debug('Cameo listeners set up');
}
