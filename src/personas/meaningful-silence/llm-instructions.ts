/**
 * LLM-Driven Silence Response Instructions
 *
 * Builds silence instruction payloads and recency-aware fallbacks for
 * generateReply(), framing prompts safely without echoing meta-directives.
 *
 * @module personas/meaningful-silence/llm-instructions
 */

import {
  generatePresenceExpression,
  isSittingWithCliche,
  type PresenceContext,
} from '../../conversation/superhuman/dynamic-presence.js';
import type { SilenceResponses } from '../../services/persona-content-loader.js';
import { buildSmartFallbackWithRecency } from '../meaningful-silence-fallbacks.js';
import type { PersonaConfig } from '../types.js';
import { getCanonicalPersonaId } from '../voice-registry.js';
import { getSilenceContent, trackPhraseUsage, wasRecentlyUsed } from './cache.js';
import type { LLMSilenceInstructions, SilenceContext, SilenceResponseType } from './types.js';
import { getVariedLongSilenceResponse } from './vibes.js';

function getSmartFallbackWithRecency(context: SilenceContext, invitesReply: boolean): string {
  return buildSmartFallbackWithRecency(context, invitesReply, {
    generateDynamicPresence: (ctx) => generatePresenceExpression(ctx as PresenceContext),
    isCliche: isSittingWithCliche,
    trackUsage: trackPhraseUsage,
    wasRecentlyUsed,
  });
}

function selectResponseStrategy(
  context: SilenceContext,
  dynamicContent: SilenceResponses | null
): { responseType: SilenceResponseType; invitesReply: boolean } | null {
  const {
    silenceDurationSeconds,
    lastUserMessage,
    recentEmotionalTone,
    wasDiscussingTopic,
    topicsDiscussed,
    turnCount,
  } = context;

  const rules = dynamicContent?.usage_rules;
  const firstThreshold = rules?.first_silence_threshold_sec ?? 12;
  const secondThreshold = rules?.second_silence_threshold_sec ?? 25;
  const questionMinTurns = rules?.thoughtful_question_min_turn_count ?? 5;

  const hasTopicsToReference =
    (topicsDiscussed && topicsDiscussed.length > 0) || wasDiscussingTopic || lastUserMessage;

  if (silenceDurationSeconds < firstThreshold || recentEmotionalTone === 'heavy') {
    return { responseType: 'comfortable_presence', invitesReply: false };
  }

  if (silenceDurationSeconds < secondThreshold && hasTopicsToReference) {
    return { responseType: 'memory_callback', invitesReply: false };
  }

  if (silenceDurationSeconds < secondThreshold) {
    return { responseType: 'comfortable_presence', invitesReply: false };
  }

  if (turnCount >= questionMinTurns) {
    const silenceNum = context.silenceResponseCount ?? 0;
    const varied = getVariedLongSilenceResponse(silenceNum, dynamicContent, context);
    if (!varied) return null;
    return { responseType: varied.type, invitesReply: varied.invitesReply };
  }

  return { responseType: 'warm_check_in', invitesReply: true };
}

function buildLLMSilenceInstructionsInternal(
  _persona: PersonaConfig,
  context: SilenceContext,
  dynamicContent: SilenceResponses | null
): LLMSilenceInstructions {
  const strategy = selectResponseStrategy(context, dynamicContent);
  if (!strategy) {
    return {
      instructions: '',
      allowInterruptions: true,
      fallback: '',
      type: 'comfortable_presence',
      invitesReply: false,
    };
  }

  const musicMinimumSec = dynamicContent?.usage_rules?.music_playing_minimum_sec ?? 20;
  if (context.isMusicPlaying && context.silenceDurationSeconds < musicMinimumSec) {
    return {
      instructions: '',
      allowInterruptions: true,
      fallback: '',
      type: 'comfortable_presence',
      invitesReply: false,
    };
  }

  const smartFallback = getSmartFallbackWithRecency(context, strategy.invitesReply);

  return {
    instructions: '',
    allowInterruptions: true,
    fallback: smartFallback,
    type: strategy.responseType,
    invitesReply: strategy.invitesReply,
  };
}

export const llmSilenceOps = {
  buildSync(persona: PersonaConfig, context: SilenceContext): LLMSilenceInstructions {
    return buildLLMSilenceInstructionsInternal(persona, context, null);
  },
  async buildAsync(
    persona: PersonaConfig,
    context: SilenceContext
  ): Promise<LLMSilenceInstructions> {
    const canonicalId = getCanonicalPersonaId(persona.id);
    const dynamicContent = await getSilenceContent(canonicalId);
    return buildLLMSilenceInstructionsInternal(persona, context, dynamicContent);
  },
};
