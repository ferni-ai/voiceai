/**
 * Graceful Interrupt Core State & Cushioning
 *
 * Leaf module split from graceful-interrupt/index.ts so speech-wrapper.ts can
 * read/reset interrupt state and apply cushioning without importing the parent barrel.
 *
 * @module speech/graceful-interrupt/interrupt-core
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'GracefulInterrupt' });

export type InterruptPhase = 'normal' | 'sensing' | 'trailing' | 'recovering';

export interface InterruptState {
  /** Current phase in interrupt handling */
  phase: InterruptPhase;
  /** When we started sensing an interrupt */
  sensingStartedAt?: number;
  /** What triggered the sensing */
  sensingTrigger?: string;
  /** Whether we've injected trailing already */
  hasTrailed: boolean;
  /** The last sentence fragment before interrupt */
  lastFragment?: string;
  /** User's emotional state during interrupt */
  userEmotion?: string;
}

export interface CushionedResponse {
  /** SSML with cushioning micro-pauses */
  ssml: string;
  /** Natural break points (character positions) */
  breakPoints: number[];
  /** Recommended chunk boundaries */
  chunks: string[];
}

export const CUSHION_TIMING = {
  /** Pause after commas (subtle breath) */
  comma: 80,
  /** Pause after periods (natural break) */
  period: 120,
  /** Pause after emotional words (processing moment) */
  emotional: 100,
  /** Pause at clause boundaries (thinking beat) */
  clause: 90,
};

const sessionStates = new Map<string, InterruptState>();

/**
 * Get or create interrupt state for a session
 */
export function getInterruptState(sessionId: string): InterruptState {
  if (!sessionStates.has(sessionId)) {
    sessionStates.set(sessionId, {
      phase: 'normal',
      hasTrailed: false,
    });
  }
  return sessionStates.get(sessionId)!;
}

/**
 * Reset interrupt state (call when session ends)
 */
export function resetInterruptState(sessionId: string): void {
  sessionStates.delete(sessionId);
}

/**
 * Add cushioning micro-pauses to response text.
 */
export function addCushioning(text: string): CushionedResponse {
  const breakPoints: number[] = [];
  const chunks: string[] = [];

  const ssmlDensity = (text.match(/<[^>]+>/g) || []).length / text.length;
  if (ssmlDensity > 0.2) {
    return {
      ssml: text,
      breakPoints: [],
      chunks: [text],
    };
  }

  let result = text;

  result = result.replace(/\.(\s+)(?=[A-Z])/g, (_match, space) => {
    return `.<break time="${CUSHION_TIMING.period}ms"/>${space}`;
  });

  result = result.replace(/,(\s+)/g, (_match, space) => {
    return `,<break time="${CUSHION_TIMING.comma}ms"/>${space}`;
  });

  result = result.replace(/—(\s*)/g, (_match, space) => {
    return `—<break time="${CUSHION_TIMING.clause}ms"/>${space || ''}`;
  });

  const breakRegex = /<break time="\d+ms"\/>/g;
  let breakMatch: RegExpExecArray | null;
  while ((breakMatch = breakRegex.exec(result)) !== null) {
    breakPoints.push(breakMatch.index);
  }

  const sentencePattern = /[.!?]+\s*(?=<break|$|[A-Z])/g;
  let lastIndex = 0;
  let sentenceMatch: RegExpExecArray | null;
  while ((sentenceMatch = sentencePattern.exec(result)) !== null) {
    const endIndex = sentenceMatch.index + sentenceMatch[0].length;
    chunks.push(result.slice(lastIndex, endIndex));
    lastIndex = endIndex;
  }
  if (lastIndex < result.length) {
    chunks.push(result.slice(lastIndex));
  }

  log.debug(
    {
      originalLength: text.length,
      cushionedLength: result.length,
      breakPoints: breakPoints.length,
      chunks: chunks.length,
    },
    'Added cushioning micro-pauses'
  );

  return {
    ssml: result,
    breakPoints,
    chunks: chunks.filter((c) => c.trim().length > 0),
  };
}

/**
 * Mark the end of recovery phase (call after first response sentence)
 */
export function endRecovery(sessionId: string): void {
  const state = getInterruptState(sessionId);
  if (state.phase === 'recovering') {
    state.phase = 'normal';
    state.hasTrailed = false;
    state.sensingStartedAt = undefined;
    state.sensingTrigger = undefined;
  }
}
