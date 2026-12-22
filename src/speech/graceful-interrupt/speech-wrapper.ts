/**
 * Interrupt-Aware Speech Wrapper
 *
 * Wraps agent speech output with graceful interrupt handling:
 * - Recovery softening after being interrupted
 * - Cushioning micro-pauses throughout for softer cuts
 * - Natural trailing when sensing incoming interrupts
 *
 * This module bridges the graceful-interrupt system to actual speech output.
 *
 * @module speech/graceful-interrupt/speech-wrapper
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { softenAfterInterrupt } from './barge-in-judge.js';
import { pickCourseChangeYield } from './course-change-yields.js';
import { addCushioning, endRecovery, getInterruptState } from './interrupt-core.js';

const log = createLogger({ module: 'InterruptSpeechWrapper' });

// =============================================================================
// TYPES
// =============================================================================

export interface InterruptContext {
  /** Was the agent interrupted on the previous turn? */
  wasInterrupted?: boolean;
  /** Type of interrupt: 'hard' (explicit stop words) or 'soft' (just started talking) */
  interruptType?: 'hard' | 'soft';
  /** User's emotional state */
  userEmotion?: string;
  /** Current persona ID */
  personaId: string;
  /** Session ID for state tracking */
  sessionId: string;
}

export interface WrappedSpeech {
  /** SSML-enhanced text ready for TTS */
  text: string;
  /** Whether recovery was applied */
  recoveryApplied: boolean;
  /** Whether cushioning was applied */
  cushioningApplied: boolean;
}

// =============================================================================
// BARGE-IN ACKNOWLEDGMENTS - Verbal Phrases Per Persona
// =============================================================================

/**
 * Short verbal acknowledgments when the user interrupts. Spoken quickly and softly
 * before the recovery opening. Keeps it natural—1–4 words max, persona-appropriate.
 *
 * - soft: User just started talking (no explicit stop words)
 * - hard: User said "wait", "hold on", etc.
 */
const BARGE_IN_ACKNOWLEDGMENTS: Record<string, { soft: string[]; hard: string[] }> = {
  ferni: {
    soft: ['Oh—', 'Yeah?', 'Mm?', 'Go ahead.', 'Sorry—'],
    hard: ['Oh, go ahead.', 'Sorry, what were you saying?', 'Yeah, go on.'],
  },
  'peter-john': {
    soft: ['Oh—', 'Yes?', 'Mm?', 'Go ahead.'],
    hard: ['Oh, of course. Go ahead.', 'Sorry, please continue.'],
  },
  'maya-santos': {
    soft: ['Oh—', 'Yeah?', 'Mm?', 'Go on.'],
    hard: ['Oh, go ahead!', 'Sorry about that.', 'Yeah, tell me.'],
  },
  'alex-chen': {
    soft: ['Oh—', 'Yeah?', 'Right—', 'Go ahead.'],
    hard: ['Oh, go ahead.', 'Sorry, continue.'],
  },
  'jordan-taylor': {
    soft: ['Oh—', 'Yeah?', 'Mm?', 'Go ahead!'],
    hard: ['Oh, my bad! Go ahead.', 'Sorry, what were you saying?'],
  },
  'nayan-patel': {
    soft: ['Ah—', 'Yes?', 'Mm?', 'Please, go on.'],
    hard: ['Ah, please continue.', 'I apologize, go ahead.'],
  },
  'joel-dickson': {
    soft: ['Oh—', 'Yes?', 'Mm?', 'Go ahead.'],
    hard: ['Oh, of course. Go ahead.', 'Sorry, please continue.'],
  },
};

/** Probability of verbal acknowledgment: soft interrupt (~60%), hard interrupt (~80%) */
const ACKNOWLEDGMENT_PROBABILITY = { soft: 0.6, hard: 0.8 };

/**
 * SSML to speak acknowledgment quickly and softly.
 * Quick speed (1.15x) + soft volume (0.72) so it doesn't compete with the main response.
 */
/** Ends an interrupt-recovery soft start: back to normal speed and volume. */
export const SOFT_START_END = '<speed ratio="1"/><volume ratio="1"/>';

const ACKNOWLEDGMENT_SSML_WRAP = '<speed ratio="1.15"/><volume ratio="0.72"/>';

// =============================================================================
// RECOVERY SSML - Persona-Specific
// =============================================================================

/**
 * Soft recovery openings that acknowledge the interrupt without drawing attention to it.
 * These feel human - like someone pausing to listen, then continuing warmly.
 *
 * Design philosophy:
 * - Hard interrupts: User explicitly said "wait" or "stop" - give them LOTS of space
 *   Long pause (400-500ms), very soft volume (0.68-0.75), slow speed (0.82-0.88)
 *
 * - Soft interrupts: User just started talking - shorter but still gentle
 *   Medium pause (250-320ms), soft volume (0.75-0.82), normal-slow speed (0.88-0.92)
 *
 * Each persona has slightly different timing that matches their character:
 * - Ferni: Warm and present, medium timing
 * - Peter: Thoughtful, deliberate pauses
 * - Maya: Gentle and patient, longer pauses
 * - Nayan: Wise and unhurried, longest pauses
 * - Alex: Direct but kind, shorter pauses
 * - Jordan: Energetic but respectful, shortest pauses
 */
const PERSONA_RECOVERY_OPENINGS: Record<string, { hard: string[]; soft: string[] }> = {
  ferni: {
    hard: [
      '<break time="420ms"/><volume ratio="0.72"/><speed ratio="0.85"/>',
      '<break time="450ms"/><volume ratio="0.70"/><speed ratio="0.82"/>',
      '<break time="380ms"/><volume ratio="0.75"/><speed ratio="0.88"/>',
    ],
    soft: [
      '<break time="280ms"/><volume ratio="0.78"/><speed ratio="0.90"/>',
      '<break time="250ms"/><volume ratio="0.80"/><speed ratio="0.92"/>',
      '<break time="300ms"/><volume ratio="0.76"/><speed ratio="0.88"/>',
    ],
  },
  'peter-john': {
    hard: [
      '<break time="400ms"/><volume ratio="0.72"/><speed ratio="0.86"/>',
      '<break time="450ms"/><volume ratio="0.70"/><speed ratio="0.84"/>',
    ],
    soft: [
      '<break time="280ms"/><volume ratio="0.78"/><speed ratio="0.90"/>',
      '<break time="260ms"/><volume ratio="0.80"/><speed ratio="0.92"/>',
    ],
  },
  'maya-santos': {
    hard: [
      '<break time="480ms"/><volume ratio="0.68"/><speed ratio="0.82"/>',
      '<break time="450ms"/><volume ratio="0.70"/><speed ratio="0.84"/>',
    ],
    soft: [
      '<break time="320ms"/><volume ratio="0.76"/><speed ratio="0.88"/>',
      '<break time="300ms"/><volume ratio="0.78"/><speed ratio="0.90"/>',
    ],
  },
  'nayan-patel': {
    hard: [
      '<break time="520ms"/><volume ratio="0.65"/><speed ratio="0.80"/>',
      '<break time="480ms"/><volume ratio="0.68"/><speed ratio="0.82"/>',
    ],
    soft: [
      '<break time="350ms"/><volume ratio="0.74"/><speed ratio="0.86"/>',
      '<break time="320ms"/><volume ratio="0.76"/><speed ratio="0.88"/>',
    ],
  },
  'alex-chen': {
    hard: [
      '<break time="350ms"/><volume ratio="0.75"/><speed ratio="0.88"/>',
      '<break time="380ms"/><volume ratio="0.72"/><speed ratio="0.86"/>',
    ],
    soft: [
      '<break time="240ms"/><volume ratio="0.82"/><speed ratio="0.92"/>',
      '<break time="260ms"/><volume ratio="0.80"/><speed ratio="0.90"/>',
    ],
  },
  'jordan-taylor': {
    hard: [
      '<break time="320ms"/><volume ratio="0.76"/><speed ratio="0.90"/>',
      '<break time="350ms"/><volume ratio="0.74"/><speed ratio="0.88"/>',
    ],
    soft: [
      '<break time="220ms"/><volume ratio="0.84"/><speed ratio="0.94"/>',
      '<break time="240ms"/><volume ratio="0.82"/><speed ratio="0.92"/>',
    ],
  },
  // Nate Holloway (joel-dickson) - Warm and measured, thoughtful pauses
  'joel-dickson': {
    hard: [
      '<break time="450ms"/><volume ratio="0.70"/><speed ratio="0.84"/>',
      '<break time="420ms"/><volume ratio="0.72"/><speed ratio="0.86"/>',
    ],
    soft: [
      '<break time="300ms"/><volume ratio="0.76"/><speed ratio="0.88"/>',
      '<break time="280ms"/><volume ratio="0.78"/><speed ratio="0.90"/>',
    ],
  },
};

/**
 * Get persona-specific recovery opening SSML
 */
function getPersonaRecoveryOpening(personaId: string, interruptType: 'hard' | 'soft'): string {
  const personaOpenings = PERSONA_RECOVERY_OPENINGS[personaId] || PERSONA_RECOVERY_OPENINGS.ferni;
  const options = personaOpenings[interruptType];
  return options[Math.floor(Math.random() * options.length)];
}

/**
 * Get optional verbal barge-in acknowledgment.
 * Uses probability based on interrupt type; returns SSML-wrapped phrase or empty string.
 */
export function getBargeInAcknowledgment(
  personaId: string,
  interruptType: 'hard' | 'soft',
  env: Record<string, string | undefined> = process.env,
  sessionId?: string
): string {
  // These words hand the floor back ("Go ahead!", "Yes?"), but this runs at the start of
  // the answer, after the caller finished: prod 2026-10-13, "Go ahead!Sure." on most of
  // Jordan's replies. Off unless BARGE_IN_ACK_WORDS=on.
  if (env.BARGE_IN_ACK_WORDS !== 'on') return '';
  const prob = ACKNOWLEDGMENT_PROBABILITY[interruptType];
  if (Math.random() >= prob) {
    return '';
  }
  const phrase = flagOn('NATURAL_COURSE_CHANGE', env)
    ? pickCourseChangeYield(personaId, interruptType, sessionId)
    : (() => {
        const personaAcks = BARGE_IN_ACKNOWLEDGMENTS[personaId] || BARGE_IN_ACKNOWLEDGMENTS.ferni;
        const pool = personaAcks[interruptType];
        return pool[Math.floor(Math.random() * pool.length)];
      })();
  if (!phrase) return '';
  return `${ACKNOWLEDGMENT_SSML_WRAP}${phrase}<break time="120ms"/> `;
}

// =============================================================================
// MAIN WRAPPER FUNCTION
// =============================================================================

/**
 * Wrap speech text with interrupt awareness.
 *
 * Call this before sending text to TTS to:
 * 1. Add recovery softening if we were just interrupted
 * 2. Add cushioning micro-pauses for softer potential cuts
 *
 * @param text - The text to speak
 * @param context - Interrupt context (wasInterrupted, interruptType, etc.)
 * @returns Wrapped speech with SSML enhancements
 *
 * @example
 * ```typescript
 * const wrapped = wrapSpeechWithInterruptAwareness(
 *   "Let me think about that...",
 *   {
 *     wasInterrupted: userData.wasInterrupted,
 *     interruptType: userData.interruptType,
 *     personaId: persona.id,
 *     sessionId: sessionId,
 *   }
 * );
 * session.say(wrapped.text, { allowInterruptions: true });
 *
 * // Clear the interrupt flag after using it
 * if (wrapped.recoveryApplied) {
 *   userData.wasInterrupted = false;
 * }
 * ```
 */
export function wrapSpeechWithInterruptAwareness(
  text: string,
  context: InterruptContext
): WrappedSpeech {
  const { interruptType, personaId, sessionId } = context;
  // Only after a real barge-in, not any overlap (barge-in-judge.ts).
  const wasInterrupted = softenAfterInterrupt(sessionId, context.wasInterrupted);

  let result = text;
  let recoveryApplied = false;
  let cushioningApplied = false;

  // 1. Apply recovery softening if we were interrupted
  if (wasInterrupted) {
    const type = interruptType || 'soft';
    const recoveryOpening = getPersonaRecoveryOpening(personaId, type);
    const verbalAck = getBargeInAcknowledgment(personaId, type, process.env, sessionId);

    result = verbalAck + recoveryOpening + result;
    recoveryApplied = true;

    log.debug(
      {
        personaId,
        interruptType: type,
        hasVerbalAck: !!verbalAck,
        textLen: text.length,
      },
      '🎭 Applied interrupt recovery softening'
    );

    // Mark recovery phase in state (for potential trailing coordination)
    const state = getInterruptState(sessionId);
    state.phase = 'recovering';
  }

  // 2. Add cushioning micro-pauses for softer potential cuts
  // Skip if text is very short (likely a backchannel) or already has heavy SSML
  const ssmlDensity = (text.match(/<[^>]+>/g) || []).length / Math.max(text.length, 1);
  if (text.length > 20 && ssmlDensity < 0.15) {
    const cushioned = addCushioning(result);
    if (cushioned.ssml !== result) {
      result = cushioned.ssml;
      cushioningApplied = true;
    }
  }

  return {
    text: result,
    recoveryApplied,
    cushioningApplied,
  };
}

/**
 * Mark that recovery has been used (call after the first sentence is spoken)
 */
export function markRecoveryComplete(sessionId: string): void {
  endRecovery(sessionId);
}

/**
 * Check if we're currently in recovery phase
 */
export function isInRecoveryPhase(sessionId: string): boolean {
  const state = getInterruptState(sessionId);
  return state.phase === 'recovering';
}

// =============================================================================
// STREAMING TRANSFORM FOR TTS PIPELINE
// =============================================================================

/**
 * Create a transform stream that adds interrupt awareness to streaming text.
 *
 * This is designed to be used in the TTS pipeline:
 * LLM output → sanitizer → interruptAwareness → TTS
 *
 * @param context - Interrupt context
 * @returns A TransformStream that adds cushioning to streamed text
 */
export function createInterruptAwareTransform(
  context: InterruptContext
): TransformStream<string, string> {
  let isFirstChunk = true;
  let buffer = '';

  const { interruptType, personaId, sessionId } = context;
  const wasInterrupted = softenAfterInterrupt(sessionId, context.wasInterrupted);
  // The recovery opening slows and quiets the first sentence only. TTS keeps
  // inline tags until they change, so end the soft start explicitly.
  let softStartOpen = Boolean(wasInterrupted);

  return new TransformStream<string, string>({
    transform(chunk, controller) {
      // Apply recovery opening to the very first chunk
      if (isFirstChunk && wasInterrupted) {
        const type = interruptType || 'soft';
        const verbalAck = getBargeInAcknowledgment(personaId, type, process.env, sessionId);
        const recoveryOpening = getPersonaRecoveryOpening(personaId, type);

        log.debug(
          {
            personaId,
            interruptType: type,
            hasVerbalAck: !!verbalAck,
          },
          '🎭 Applied streaming recovery opening'
        );

        controller.enqueue(verbalAck + recoveryOpening);
        isFirstChunk = false;
      } else {
        isFirstChunk = false;
      }

      // Buffer chunks and add micro-pauses at sentence boundaries
      buffer += chunk;

      // Look for natural pause points in the buffer
      const pauseMatch = buffer.match(/([.!?])\s+/);
      if (pauseMatch && pauseMatch.index !== undefined) {
        // Emit up to and including the pause point, with a micro-break
        const pauseIndex = pauseMatch.index + pauseMatch[0].length;
        const toEmit = buffer.slice(0, pauseIndex);
        buffer = buffer.slice(pauseIndex);

        // Add a subtle micro-pause after sentence-ending punctuation
        let withPause = toEmit.replace(/([.!?])\s*$/, '$1<break time="80ms"/> ');
        if (softStartOpen) {
          withPause += SOFT_START_END;
          softStartOpen = false;
        }
        controller.enqueue(withPause);
      }
    },
    flush(controller) {
      // Emit any remaining buffered content
      if (buffer.length > 0) {
        controller.enqueue(buffer);
      }

      // Mark recovery complete at end of utterance
      if (wasInterrupted) {
        endRecovery(sessionId);
      }
    },
  });
}

// =============================================================================
// EXPORTS
// =============================================================================

export default {
  wrapSpeechWithInterruptAwareness,
  createInterruptAwareTransform,
  markRecoveryComplete,
  isInRecoveryPhase,
};
