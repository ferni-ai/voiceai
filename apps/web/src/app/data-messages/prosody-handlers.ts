/**
 * Voice Prosody, Breath Sync, Biomarker & Breathing Exercise Handlers
 *
 * Bridges real-time audio prosody, breath synchronization, biomarkers, and guided breathing.
 */

import type { DataMessage } from '../../types/events.js';
import { ferni } from '../../ui/better-than-human.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { createLogger } from '../../utils/logger.js';
import type { BreathSyncEvent, DataMessageDeps, VoiceProsodyEvent } from './types.js';

const log = createLogger('DataMessageHandlers');

function applyProsodyMicroExpressions(event: VoiceProsodyEvent, isSighing: boolean): void {
  const { playMicroExpression } = ferni;

  if (event.stressLevel > 0.7) {
    playMicroExpression('protective');
    log.debug('🛡️ High stress detected - protective micro-expression');
  }

  if (event.anxietyMarkers && event.stressLevel > 0.5) {
    playMicroExpression('concern_flash');
    log.debug('💚 Anxiety markers detected - concern flash');
  }

  if (event.stressLevel > 0.7 && event.anxietyMarkers) {
    playMicroExpression('warmth_pulse');
    log.debug('💛 Voice breaking detected - warmth pulse');
  }

  if (event.valence < 0.3) {
    playMicroExpression('noticing');
    log.debug('👀 Low valence detected - noticing');
  }

  if (event.arousal > 0.7 && event.valence > 0.6) {
    playMicroExpression('delight_flash');
    log.debug('✨ High excitement detected - delight flash');
  }

  if (isSighing) {
    playMicroExpression('warmth_pulse');
    log.debug('😮‍💨 Sighing detected - warmth pulse');
  }
}

/**
 * Handle voice prosody data from backend for Ferni EQ concern detection and breath sync.
 */
export function handleVoiceProsody(event: VoiceProsodyEvent): void {
  log.debug('🚀 Voice prosody received', {
    stressLevel: event.stressLevel,
    anxietyMarkers: event.anxietyMarkers,
    valence: event.valence,
  });

  const isSighing =
    (event.breathiness !== undefined && event.breathiness > 0.6) ||
    (event.speechRate !== undefined && event.speechRate < 0.3);

  applyProsodyMicroExpressions(event, isSighing);

  const concernParams: Parameters<typeof ferni.analyzeConcern>[0] = {
    voiceStrain: event.stressLevel,
    voiceBreaking: event.stressLevel > 0.7 && event.anxietyMarkers,
    pauseFrequency:
      event.pauseDuration !== undefined ? Math.min(1, event.pauseDuration / 1000) : undefined,
    sighing: isSighing,
  };

  const concernLevel = ferni.analyzeConcern(concernParams);
  if (concernLevel !== 'none') {
    log.info('🚀 Ferni EQ concern detected', { concernLevel, stressLevel: event.stressLevel });
  }

  if (event.pauseDuration !== undefined && event.pauseDuration > 200) {
    ferni.detectUserBreathRate([event.pauseDuration]);
  }
}

/**
 * Handle breath sync data from backend for Ferni EQ avatar breathing synchronization.
 */
export function handleBreathSync(event: BreathSyncEvent): void {
  log.debug('🫁 Breath sync received', {
    syncQuality: event.syncQuality,
    pacing: event.pacing,
    hasBreathMarkers: event.hasBreathMarkers,
  });

  if (event.syncQuality < 0.3) {
    log.debug('🫁 Breath sync quality too low, skipping');
    return;
  }

  ferni.setBreathSyncEnabled(true);

  const baseBreathRate = 15;
  const adjustedRate = baseBreathRate * event.pacing;
  const msPerBreath = 60000 / adjustedRate;
  const pauseDurations = [
    msPerBreath * 0.95,
    msPerBreath * 1.02,
    msPerBreath * 0.98,
    msPerBreath * 1.01,
    msPerBreath * 0.97,
  ];

  ferni.detectUserBreathRate(pauseDurations);

  if (event.syncQuality > 0.6) {
    ferni.syncBreathing();
    log.info('🫁 Breath sync activated', {
      rate: adjustedRate.toFixed(1),
      quality: event.syncQuality.toFixed(2),
    });
  }

  window.dispatchEvent(
    new CustomEvent('ferni:breath-sync', {
      detail: {
        rate: adjustedRate,
        depth: event.syncQuality > 0.7 ? 'deep' : event.syncQuality > 0.5 ? 'medium' : 'shallow',
      },
    })
  );
}

/**
 * Handle voice biomarkers - stress, fatigue, anxiety from turn-handler.
 * Converts biomarker state into EQ humanization signals for the avatar.
 */
export function handleVoiceBiomarkers(
  message: DataMessage,
  emitBthSignal: DataMessageDeps['emitBthSignal']
): void {
  const msg = message as Record<string, unknown>;
  const stressLevel = msg['stressLevel'] as number | undefined;
  const energyLevel = msg['energyLevel'] as number | undefined;
  const state = msg['state'] as string | undefined;
  const intervention = msg['intervention'] as string | undefined;

  log.info('🩺 Voice biomarkers received', { state, stressLevel, energyLevel });

  if (stressLevel !== undefined && stressLevel > 0.7) {
    ferni.playMicroExpression(stressLevel > 0.9 ? 'protective' : 'concern_flash');
    ferni.analyzeConcern({ voiceStrain: stressLevel });
    ferniExpressions.setExpression('attentive', 400, 3000);
    log.debug('🩺 Biomarker stress → concern mode', { stressLevel, state });
  }

  if (energyLevel !== undefined && energyLevel < 0.3) {
    emitBthSignal({
      signalType: 'somatic_presence',
      intensity: 1 - energyLevel,
      somaticType: 'settling',
    });
    log.debug('🩺 Biomarker low energy → somatic_presence', { energyLevel });
  }

  document.dispatchEvent(new CustomEvent('ferni:voice-biomarkers', { detail: message }));

  if (intervention) {
    log.info('🩺 Biomarker intervention:', intervention);
  }
}

/**
 * Open the guided breathing exercise modal from a data message.
 */
export function handleBreathingExercise(message: DataMessage): void {
  const technique = typeof message['technique'] === 'string' ? message['technique'] : undefined;
  const purpose = typeof message['purpose'] === 'string' ? message['purpose'] : undefined;
  const pattern = typeof message['pattern'] === 'string' ? message['pattern'] : undefined;
  void import('../../ui/breathing-guide-modal.ui.js').then(({ openBreathingGuideModal }) => {
    openBreathingGuideModal({ technique, purpose, pattern });
  });
}
