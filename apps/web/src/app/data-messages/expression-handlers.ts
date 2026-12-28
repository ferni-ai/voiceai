/**
 * Emotion, Expression & Persona Mood Handlers
 *
 * Updates waveform emotion, coach glow, Pixar lid expressions, Luxo token expressions, and mood UI.
 */

import { delightService } from '../../services/delight.service.js';
import type {
  EmotionEvent,
  ExpressionEvent,
  ExpressionUpdateEvent,
  MoodEvent,
} from '../../types/events.js';
import { coachUI } from '../../ui/coach.ui.js';
import { ferniExpressions, type EmotionalExpression } from '../../ui/ferni-expressions.ui.js';
import * as luxoExpressions from '../../ui/luxo-expressions.ui.js';
import { moodUI } from '../../ui/mood.ui.js';
import { presenceUI } from '../../ui/presence.ui.js';
import { waveformUI } from '../../ui/waveform.ui.js';
import { createLogger } from '../../utils/logger.js';
import type { DataMessageDeps } from './types.js';

const log = createLogger('DataMessageHandlers');

type VoiceGlowEmotion =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'calm'
  | 'thoughtful'
  | 'empathetic'
  | 'serious'
  | 'anxious'
  | 'encouraging';

const VOICE_EMOTION_MAP: Record<string, VoiceGlowEmotion> = {
  neutral: 'neutral',
  happy: 'happy',
  sad: 'empathetic',
  anxious: 'anxious',
  excited: 'excited',
  frustrated: 'serious',
  calm: 'calm',
};

function triggerPixarEmotionResponse(emotion: EmotionEvent['emotion'], intensity: number): void {
  switch (emotion) {
    case 'happy':
      if (intensity > 0.7) {
        ferniExpressions.delight();
      } else {
        ferniExpressions.happy(800);
      }
      break;
    case 'excited':
      ferniExpressions.excited();
      break;
    case 'sad':
      ferniExpressions.empathy();
      break;
    case 'anxious':
      ferniExpressions.setExpression('empathetic', 300, 2000);
      break;
    case 'frustrated':
      ferniExpressions.curious();
      break;
    case 'calm':
      ferniExpressions.setExpression('empathetic', 400, 1500);
      break;
    case 'neutral':
    default:
      break;
  }
}

/**
 * Handle emotion events from voice prosody analysis.
 */
export function handleEmotion(event: EmotionEvent): void {
  if (event.confidence < 0.4) return;

  waveformUI.setEmotion(event.emotion, event.intensity);
  coachUI.setEmotion?.(event.emotion);

  const voiceEmotion = VOICE_EMOTION_MAP[event.emotion] ?? 'neutral';
  presenceUI.setVoiceEmotion(voiceEmotion);

  if (event.intensity > 0.8) {
    presenceUI.setSpeakingIntensity('exclamation');
  } else if (event.intensity > 0.6) {
    presenceUI.setSpeakingIntensity('emphasis');
  } else if (event.intensity < 0.3) {
    presenceUI.setSpeakingIntensity('whisper');
  } else {
    presenceUI.setSpeakingIntensity('normal');
  }

  if (event.confidence > 0.6 && event.intensity > 0.5) {
    triggerPixarEmotionResponse(event.emotion, event.intensity);
  }
}

const EXPRESSION_ACTIONS: Record<string, () => void> = {
  happy: () => ferniExpressions.happy(800),
  joy: () => ferniExpressions.happy(800),
  smile: () => ferniExpressions.happy(800),
  '😊': () => ferniExpressions.happy(800),
  '😄': () => ferniExpressions.happy(800),
  '🙂': () => ferniExpressions.happy(800),
  excited: () => ferniExpressions.excited(),
  enthusiasm: () => ferniExpressions.excited(),
  '🎉': () => ferniExpressions.excited(),
  '🥳': () => ferniExpressions.excited(),
  delight: () => ferniExpressions.delight(),
  delighted: () => ferniExpressions.delight(),
  '✨': () => ferniExpressions.delight(),
  '🌟': () => ferniExpressions.delight(),
  thinking: () => ferniExpressions.contemplation(2000),
  pondering: () => ferniExpressions.contemplation(2000),
  considering: () => ferniExpressions.contemplation(2000),
  '🤔': () => ferniExpressions.contemplation(2000),
  '💭': () => ferniExpressions.contemplation(2000),
  curious: () => ferniExpressions.curious(),
  interested: () => ferniExpressions.curious(),
  intrigued: () => ferniExpressions.curious(),
  '🧐': () => ferniExpressions.curious(),
  surprised: () => ferniExpressions.surprise(),
  wow: () => ferniExpressions.surprise(),
  amazed: () => ferniExpressions.surprise(),
  '😮': () => ferniExpressions.surprise(),
  '😲': () => ferniExpressions.surprise(),
  '🤯': () => ferniExpressions.surprise(),
  doubletake: () => ferniExpressions.realization(),
  waitwhat: () => ferniExpressions.realization(),
  '👀': () => ferniExpressions.realization(),
  empathy: () => ferniExpressions.empathy(),
  understanding: () => ferniExpressions.empathy(),
  compassion: () => ferniExpressions.empathy(),
  '🫂': () => ferniExpressions.empathy(),
  '💙': () => ferniExpressions.empathy(),
  sad: () => ferniExpressions.sad(),
  concerned: () => ferniExpressions.sad(),
  '😢': () => ferniExpressions.sad(),
  '😔': () => ferniExpressions.sad(),
  worried: () => ferniExpressions.worry(),
  concern: () => ferniExpressions.worry(),
  '😟': () => ferniExpressions.worry(),
  '😰': () => ferniExpressions.worry(),
  skeptical: () => ferniExpressions.skeptical(),
  hmm: () => ferniExpressions.skeptical(),
  really: () => ferniExpressions.skeptical(),
  '🤨': () => ferniExpressions.skeptical(),
  sleepy: () => ferniExpressions.sleepy(),
  tired: () => ferniExpressions.sleepy(),
  yawn: () => ferniExpressions.sleepy(),
  '😴': () => ferniExpressions.sleepy(),
  '🥱': () => ferniExpressions.sleepy(),
  love: () => ferniExpressions.delight(),
  heart: () => ferniExpressions.delight(),
  '❤️': () => ferniExpressions.delight(),
  '💕': () => ferniExpressions.delight(),
  idea: () => ferniExpressions.realization(),
  lightbulb: () => ferniExpressions.realization(),
  '💡': () => ferniExpressions.realization(),
};

/**
 * Handle emoji/keyword expression events from agents.
 */
export function handleExpression(event: ExpressionEvent): void {
  const expressionType = (event.emoji || '').toLowerCase();
  log.debug('Expression event:', expressionType);

  const action = EXPRESSION_ACTIONS[expressionType];
  if (action) {
    action();
  } else if (expressionType) {
    log.debug('Unknown expression type:', expressionType);
  }
}

/**
 * Handle Luxo expression update events (100+ expression token system).
 */
export function processExpressionUpdate(
  event: ExpressionUpdateEvent,
  setLuxoExpression: DataMessageDeps['setLuxoExpression']
): void {
  const { expression, duration = 300, hold = 0 } = event;
  log.info('🎭 Expression update received:', { expression, duration, hold });

  if (!luxoExpressions.hasExpression(expression)) {
    log.warn('Unknown Luxo expression:', expression);
    ferniExpressions.setExpression(expression as EmotionalExpression, duration, hold);
    return;
  }

  setLuxoExpression(expression, { duration, hold });

  window.dispatchEvent(
    new CustomEvent('ferni:expression-update', {
      detail: {
        expression,
        duration,
        hold,
        timestamp: event.timestamp,
      },
    })
  );

  log.debug('🎭 Luxo expression set:', expression);
}

/**
 * Handle persona mood events from the humanizing system.
 */
export function handleMood(event: MoodEvent): void {
  moodUI.setPersonaMood(
    event.state,
    event.energyLevel,
    event.relationshipStage,
    event.hasTransition ?? false
  );

  if (event.hasTransition) {
    delightService.haptic('medium');
  }
}
