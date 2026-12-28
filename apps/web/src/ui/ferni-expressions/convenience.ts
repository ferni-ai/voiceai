/**
 * Brand-aligned convenience expression helpers for Ferni Expressions UI.
 *
 * @module ui/ferni-expressions/convenience
 */

import { DURATION } from '../../config/animation-constants.js';
import type { EmotionalExpression } from './types.js';

export interface ConvenienceDeps {
  setExpression: (expression: EmotionalExpression, duration?: number, hold?: number) => void;
  playHeldPose: (peakExpression?: EmotionalExpression, holdDuration?: number) => void;
  playContemplation: (duration?: number) => void;
  playNoticing: (duration?: number) => void;
}

export interface ConvenienceExpressions {
  expressHappy: (hold?: number) => void;
  expressDelight: () => void;
  expressSurprise: () => void;
  expressCuriosity: () => void;
  expressSkepticism: () => void;
  expressWorry: () => void;
  expressSadness: () => void;
  expressSleepy: () => void;
  expressEmpathy: () => void;
  expressExcitement: () => void;
  expressContemplation: () => void;
  expressNoticing: () => void;
  expressHoldingSpace: () => void;
  expressFrustrated: () => void;
  expressAnxious: () => void;
  expressListening: () => void;
  expressSpeaking: () => void;
}

export function createConvenienceExpressions(deps: ConvenienceDeps): ConvenienceExpressions {
  return {
    expressHappy: (hold: number = 0): void => {
      deps.setExpression('happy', DURATION.SLOW, hold);
    },
    expressDelight: (): void => {
      deps.setExpression('delighted', DURATION.SLOW, DURATION.CELEBRATION);
    },
    expressSurprise: (): void => {
      deps.playHeldPose('surprised', DURATION.MODERATE);
    },
    expressCuriosity: (): void => {
      deps.setExpression('curious', DURATION.SLOW, DURATION.SLOW);
    },
    expressSkepticism: (): void => {
      deps.setExpression('skeptical', DURATION.SLOW, DURATION.MODERATE);
    },
    expressWorry: (): void => {
      deps.playNoticing();
    },
    expressSadness: (): void => {
      deps.setExpression('sad', DURATION.MODERATE, 0);
    },
    expressSleepy: (): void => {
      deps.setExpression('sleepy', DURATION.GLACIAL, 0);
    },
    expressEmpathy: (): void => {
      deps.setExpression('empathetic', DURATION.SLOW, DURATION.CELEBRATION);
    },
    expressExcitement: (): void => {
      deps.playHeldPose('excited', DURATION.MODERATE);
    },
    expressContemplation: (): void => {
      deps.playContemplation();
    },
    expressNoticing: (): void => {
      deps.playNoticing();
    },
    expressHoldingSpace: (): void => {
      deps.setExpression('holdingSpace', DURATION.MODERATE, 0);
    },
    expressFrustrated: (): void => {
      deps.setExpression('worried', DURATION.SLOW, DURATION.CELEBRATION);
    },
    expressAnxious: (): void => {
      deps.setExpression('worried', DURATION.NORMAL, 0);
    },
    expressListening: (): void => {
      deps.setExpression('curious', DURATION.NORMAL, 0);
    },
    expressSpeaking: (): void => {
      deps.setExpression('neutral', DURATION.FAST, 0);
    },
  };
}
