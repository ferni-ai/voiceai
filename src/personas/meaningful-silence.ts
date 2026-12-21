/**
 * Meaningful Silence System
 *
 * When the user pauses, don't just say "Still there?"
 * Make those quiet moments feel like genuine human connection.
 *
 * Public facade preserving 100% backward-compatible exports while delegating
 * implementation to focused submodules under `src/personas/meaningful-silence/`.
 *
 * @module personas/meaningful-silence
 */

import type {
  GeneratedQuestion,
  QuestionContext,
} from '../intelligence/coaching/dynamic-questions.js';
import { getLogger } from '../utils/safe-logger.js';
import { getSilenceContent, silenceCacheOps } from './meaningful-silence/cache.js';
import {
  getDynamicThoughtfulQuestion,
  silenceQuestionOps,
} from './meaningful-silence/dynamic-questions.js';
import { llmSilenceOps } from './meaningful-silence/llm-instructions.js';
import { getMeaningfulSilenceResponse } from './meaningful-silence/response-generator.js';
import type {
  LLMSilenceInstructions,
  SilenceContext,
  SilenceResponse,
  SilenceResponseType,
} from './meaningful-silence/types.js';
import type { PersonaConfig } from './types.js';

const log = getLogger();

export { extractMemorableMoments, mergeMemorableMoments } from './meaningful-silence-moments.js';
export {
  playAmbientMusicDuringSilence,
  SilenceHandler,
  stopAmbientMusic,
} from './meaningful-silence/handler.js';
export { getDynamicThoughtfulQuestion, getMeaningfulSilenceResponse, getSilenceContent };
export type {
  GeneratedQuestion,
  LLMSilenceInstructions,
  QuestionContext,
  SilenceContext,
  SilenceResponse,
  SilenceResponseType,
};

/** Clear recency tracking for session */
export function clearSilenceRecency(sessionId: string): void {
  silenceCacheOps.clearSilenceRecency(sessionId);
}

/** Preload silence content for a persona */
export async function preloadSilenceContent(personaId: string): Promise<void> {
  await silenceCacheOps.preloadSilenceContent(personaId);
}

/** Clear the silence content cache (for testing) */
export function clearSilenceContentCache(): void {
  silenceCacheOps.clearSilenceContentCache();
}

/** Convert SilenceContext to QuestionContext */
export function silenceContextToQuestionContext(
  context: SilenceContext,
  persona: PersonaConfig,
  sessionId: string
): QuestionContext {
  return silenceQuestionOps.silenceContextToQuestionContext(context, persona, sessionId);
}

/** Get a micro-story using dynamic content if available */
export async function getMicroStoryAsync(persona: PersonaConfig): Promise<string | null> {
  return silenceQuestionOps.getMicroStoryAsync(persona);
}

/** Get a thoughtful question using dynamic content if available */
export async function getThoughtfulQuestionAsync(
  persona: PersonaConfig,
  topics: string[]
): Promise<string> {
  return silenceQuestionOps.getThoughtfulQuestionAsync(persona, topics);
}

/** Get a music offering using dynamic content if available */
export async function getMusicOfferingAsync(persona: PersonaConfig): Promise<string> {
  return silenceQuestionOps.getMusicOfferingAsync(persona);
}

/** Get time-aware response using dynamic content if available */
export async function getTimeAwareResponseAsync(
  persona: PersonaConfig,
  hour: number,
  isWeekend: boolean
): Promise<string | null> {
  return silenceQuestionOps.getTimeAwareResponseAsync(persona, hour, isWeekend);
}

/** Get a meaningful silence response with full LLM-powered question generation */
export async function getMeaningfulSilenceResponseAsync(
  persona: PersonaConfig,
  context: SilenceContext,
  sessionId: string
): Promise<SilenceResponse & { intent?: string }> {
  const { silenceDurationSeconds, recentEmotionalTone } = context;

  if (silenceDurationSeconds < 15 || recentEmotionalTone === 'heavy') {
    return getMeaningfulSilenceResponse(persona, context);
  }

  if (silenceDurationSeconds >= 15 && silenceDurationSeconds < 40) {
    try {
      const { text, intent } = await getDynamicThoughtfulQuestion(context, persona, sessionId);
      return { type: 'thoughtful_question', text, invitesReply: true, intent };
    } catch (error) {
      log.warn({ error: String(error) }, 'Async question generation failed');
    }
  }

  return getMeaningfulSilenceResponse(persona, context);
}

/** @deprecated Instructions are now framed as inner monologue to prevent LLM echoing. */
export function buildLLMSilenceInstructions(
  persona: PersonaConfig,
  context: SilenceContext
): LLMSilenceInstructions {
  return llmSilenceOps.buildSync(persona, context);
}

/** @deprecated Instructions are now framed as inner monologue to prevent LLM echoing. */
export async function buildLLMSilenceInstructionsAsync(
  persona: PersonaConfig,
  context: SilenceContext
): Promise<LLMSilenceInstructions> {
  return llmSilenceOps.buildAsync(persona, context);
}

/** @deprecated Instructions are now framed as inner monologue to prevent LLM echoing. */
export function getLLMSilenceInstructions(
  persona: PersonaConfig,
  context: SilenceContext
): LLMSilenceInstructions {
  return llmSilenceOps.buildSync(persona, context);
}

/** @deprecated Instructions are now framed as inner monologue to prevent LLM echoing. */
export async function getLLMSilenceInstructionsAsync(
  persona: PersonaConfig,
  context: SilenceContext
): Promise<LLMSilenceInstructions> {
  return llmSilenceOps.buildAsync(persona, context);
}

export default getMeaningfulSilenceResponse;
