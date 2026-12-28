/**
 * Luxo expression update dispatch for the frontend avatar system.
 *
 * Maps backend emotional analysis and concern levels to Luxo expression IDs
 * and dispatches `expression_update` data messages.
 *
 * @module LuxoExpressionDispatch
 */

import { createLogger } from '../../utils/safe-logger.js';
import { DEFAULT_EXPRESSION_INTENSITY } from '../../config/emotion-thresholds.js';

const log = createLogger({ module: 'EmotionEventDispatcher' });

/** Function to send data message (passed from voice-agent context). */
export type SendDataMessageFn = (type: string, payload: Record<string, unknown>) => Promise<void>;

/**
 * Luxo expression IDs available for dispatch.
 * @see design-system/tokens/expressions.json
 */
export type LuxoExpressionId =
  | 'neutral'
  | 'listening'
  | 'speaking'
  | 'happy'
  | 'joyful'
  | 'delighted'
  | 'amused'
  | 'pleased'
  | 'content'
  | 'excited'
  | 'grateful'
  | 'proud'
  | 'warm'
  | 'caring'
  | 'loving'
  | 'tender'
  | 'supportive'
  | 'compassionate'
  | 'empathetic'
  | 'nurturing'
  | 'thinking'
  | 'pondering'
  | 'contemplating'
  | 'focused'
  | 'processing'
  | 'reflecting'
  | 'analyzing'
  | 'present'
  | 'grounded'
  | 'calm'
  | 'serene'
  | 'peaceful'
  | 'encouraging'
  | 'cheering'
  | 'guiding'
  | 'wise'
  | 'knowing'
  | 'concerned'
  | 'worried'
  | 'sympathetic'
  | 'understanding'
  | 'comforting'
  | 'playful'
  | 'mischievous'
  | 'interested'
  | 'curious'
  | 'surprised'
  | 'attentive'
  | 'determined'
  | 'confident';

/** Expression update payload for frontend. */
export interface ExpressionUpdatePayload {
  type: 'expression_update';
  expression: LuxoExpressionId;
  intensity?: number;
  duration?: number;
  hold?: number;
  timestamp: number;
}

const EMOTION_TO_EXPRESSION: Record<string, LuxoExpressionId[]> = {
  happy: ['happy', 'joyful', 'pleased'],
  excited: ['excited', 'delighted', 'joyful'],
  grateful: ['grateful', 'warm', 'tender'],
  loving: ['loving', 'tender', 'warm'],
  hopeful: ['encouraging', 'warm', 'supportive'],
  proud: ['proud', 'confident', 'pleased'],
  curious: ['curious', 'attentive', 'interested'],
  amused: ['amused', 'playful', 'delighted'],
  thoughtful: ['contemplating', 'reflecting', 'pondering'],
  processing: ['processing', 'thinking', 'focused'],
  calm: ['calm', 'serene', 'peaceful'],
  sad: ['concerned', 'sympathetic', 'comforting'],
  anxious: ['supportive', 'calm', 'grounded'],
  stressed: ['understanding', 'supportive', 'calm'],
  frustrated: ['understanding', 'calm', 'supportive'],
  overwhelmed: ['comforting', 'supportive', 'calm'],
  fearful: ['comforting', 'supportive', 'warm'],
  lonely: ['warm', 'compassionate', 'nurturing'],
  neutral: ['neutral', 'present', 'listening'],
};

const CONCERN_LEVEL_TO_EXPRESSION: Record<string, LuxoExpressionId> = {
  crisis: 'comforting',
  elevated: 'concerned',
  moderate: 'sympathetic',
  mild: 'attentive',
  none: 'present',
};

function getExpressionForEmotion(emotion: string, intensity: number): LuxoExpressionId {
  const candidates = EMOTION_TO_EXPRESSION[emotion] ?? ['neutral'];
  const index = Math.min(Math.floor(intensity * candidates.length), candidates.length - 1);
  return candidates[index];
}

/** Options for dispatching expression updates. */
export interface ExpressionDispatchOptions {
  expression?: LuxoExpressionId;
  emotion?: string;
  intensity?: number;
  duration?: number;
  hold?: number;
  concernLevel?: 'none' | 'mild' | 'moderate' | 'elevated' | 'crisis';
}

/** Dispatch an `expression_update` message to set the frontend Luxo avatar expression. */
export async function dispatchExpressionUpdate(
  options: ExpressionDispatchOptions,
  sendDataMessage: SendDataMessageFn
): Promise<void> {
  const {
    expression,
    emotion,
    intensity = DEFAULT_EXPRESSION_INTENSITY,
    duration = 300,
    hold = 0,
    concernLevel,
  } = options;

  let expressionToUse: LuxoExpressionId;

  if (expression) {
    expressionToUse = expression;
  } else if (concernLevel && concernLevel !== 'none') {
    expressionToUse = CONCERN_LEVEL_TO_EXPRESSION[concernLevel];
  } else if (emotion) {
    expressionToUse = getExpressionForEmotion(emotion, intensity);
  } else {
    expressionToUse = 'neutral';
  }

  try {
    await sendDataMessage('expression_update', {
      expression: expressionToUse,
      intensity,
      duration,
      hold,
      timestamp: Date.now(),
    });

    log.debug(
      { expression: expressionToUse, intensity, duration },
      '🎭 Expression update dispatched to frontend'
    );
  } catch (error) {
    log.warn({ error: String(error) }, 'Expression update dispatch failed');
  }
}
