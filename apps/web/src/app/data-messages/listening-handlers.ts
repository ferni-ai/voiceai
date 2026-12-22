/**
 * Active Listening, Anticipation & Laughter Handlers
 *
 * Real-time conversational listening cues: emotional anticipation, speech state nods, and shared laughter.
 */

import { ferni } from '../../ui/better-than-human.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { createLogger } from '../../utils/logger.js';
import type { AnticipationSignalEvent, LaughterDetectedEvent, SpeechStateEvent } from './types.js';

const log = createLogger('DataMessageHandlers');

/**
 * Handle anticipation signals sent BEFORE turn completion.
 */
export function handleAnticipationSignal(event: AnticipationSignalEvent): void {
  const { intent, emotionTrajectory, predictedEmotion, emotionConfidence, urgency } = event;

  if (emotionConfidence < 0.6) {
    log.debug('🔮 Anticipation below threshold:', { emotionConfidence });
    return;
  }

  log.info('🔮 BETTER THAN HUMAN: Anticipation signal received', {
    intent,
    emotionTrajectory,
    predictedEmotion,
    urgency,
  });

  const { playMicroExpression } = ferni;

  const toneFromTrajectory: 'rising' | 'falling' | 'flat' =
    emotionTrajectory === 'rising'
      ? 'rising'
      : emotionTrajectory === 'falling'
        ? 'falling'
        : 'flat';

  ferni.anticipateEmotion({
    transcript: '',
    tone: toneFromTrajectory,
    energy: urgency === 'high' ? 0.9 : urgency === 'low' ? 0.3 : 0.6,
  });

  switch (predictedEmotion) {
    case 'sad':
    case 'distressed':
    case 'anxious':
      playMicroExpression('warmth_pulse');
      if (emotionConfidence > 0.7) {
        ferniExpressions.setExpression('attentive', 400, 2000);
      }
      break;

    case 'excited':
    case 'happy':
    case 'hopeful':
      playMicroExpression('delight_flash');
      if (emotionTrajectory === 'rising') {
        ferniExpressions.setExpression('excited', 300, 1500);
      }
      break;

    case 'angry':
    case 'frustrated':
      playMicroExpression('noticing');
      ferniExpressions.setExpression('attentive', 500, 3000);
      break;

    case 'contemplative':
    case 'thoughtful':
      playMicroExpression('contemplation');
      ferniExpressions.setExpression('contemplative', 400, 2500);
      break;

    default:
      playMicroExpression('recognition');
  }

  if (emotionTrajectory === 'volatile') {
    ferniExpressions.setExpression('holdingSpace', 500, 4000);
  } else if (emotionTrajectory === 'falling') {
    playMicroExpression('warmth_pulse');
  }

  if (urgency === 'high') {
    ferni.analyzeConcern({ transcript: predictedEmotion });
  }
}

/**
 * Handle speech state events for active listening feedback during user speech.
 */
export function handleSpeechState(event: SpeechStateEvent): void {
  const eventType: string = event.type;
  const innerType =
    eventType === 'speech_state' ? event.innerType : (eventType as SpeechStateEvent['innerType']);

  log.debug('🎭 Speech state event received', {
    innerType,
    pauseType: event.pauseType,
    nodType: event.nodType,
    durationMs: event.durationMs,
  });

  switch (innerType) {
    case 'speech_start':
      ferni.startActiveListening();
      log.debug('🎭 Active listening started');
      break;

    case 'speech_pause':
      if (event.nodType === 'visible') {
        ferni.playMicroExpression('understanding');
      } else if (event.nodType === 'subtle') {
        ferni.playMicroExpression('noticing');
      } else {
        ferni.playMicroExpression('recognition');
      }

      if (event.pauseType === 'thinking' || event.pauseType === 'emphasis') {
        ferni.playMicroExpression('contemplation');
      }
      break;

    case 'speech_end':
      if (event.breathRate) {
        ferni.setBreathSyncEnabled(true);
        Reflect.set(window, '__ferniBreathRate', event.breathRate);
      }
      break;

    case 'breath_detected':
      if (event.breathRate) {
        ferni.setBreathSyncEnabled(true);
        Reflect.set(window, '__ferniBreathRate', event.breathRate);
        log.debug('🫁 Breath sync updated', { breathRate: event.breathRate });
      }
      break;
  }
}

/**
 * Handle user laughter detection for shared joy responses.
 */
export function handleLaughterDetected(event: LaughterDetectedEvent): void {
  log.info('😄 BETTER THAN HUMAN: User laughter detected!', {
    laughType: event.laughType,
    socialFunction: event.socialFunction,
    confidence: event.confidence,
  });

  const { playMicroExpression } = ferni;

  if (event.confidence < 0.6) {
    log.debug('Laughter confidence too low, subtle response only');
    playMicroExpression('warmth_pulse');
    return;
  }

  switch (event.laughType) {
    case 'hearty':
      playMicroExpression('delight_flash');
      setTimeout(() => {
        ferniExpressions.setExpression('delighted', 400, 2500);
      }, 50);
      break;

    case 'laugh':
      playMicroExpression('delight_flash');
      ferniExpressions.setExpression('happy', 350, 2000);
      break;

    case 'chuckle':
    case 'giggle':
      playMicroExpression('warmth_pulse');
      ferniExpressions.setExpression('pleased', 300, 1500);
      break;

    case 'nervous':
      playMicroExpression('recognition');
      ferniExpressions.setExpression('warm', 400, 2000);
      break;

    case 'polite':
      playMicroExpression('warmth_pulse');
      ferniExpressions.setExpression('pleased', 250, 1000);
      break;

    default:
      playMicroExpression('warmth_pulse');
      ferniExpressions.setExpression('warm', 300, 1500);
  }

  if (event.socialFunction === 'relief') {
    setTimeout(() => {
      playMicroExpression('warmth_pulse');
    }, 300);
  } else if (event.socialFunction === 'affiliation') {
    setTimeout(() => {
      playMicroExpression('recognition');
    }, 200);
  }
}
