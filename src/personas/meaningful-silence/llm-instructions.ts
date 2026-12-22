/**
 * LLM-Driven Silence Response Instructions
 *
 * Builds silence instruction payloads and recency-aware fallbacks for
 * generateReply(), framing prompts safely without echoing meta-directives.
 *
 * @module personas/meaningful-silence/llm-instructions
 */

import { flagOn, type Env } from '../../config/env-flag.js';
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

function buildOrganicSilenceInstruction(
  persona: PersonaConfig,
  context: SilenceContext,
  strategy: { responseType: SilenceResponseType; invitesReply: boolean }
): string {
  const personaName = persona.name || 'yourself';
  const baseVoice = `Stay in your own natural voice as ${personaName}. Keep it to one brief, unscripted sentence. Never use therapy clichés or stock catchphrases.`;
  if (context.recentEmotionalTone === 'heavy') {
    return `${baseVoice} The call has been heavy and went quiet. Offer gentle, unhurried presence with no question and no pressure to speak.`;
  }
  switch (strategy.responseType) {
    case 'memory_callback':
      return `${baseVoice} The conversation paused after what they were just talking about. Offer one light, natural thought tied to the thread without interrogating them.`;
    case 'warm_check_in':
      return `${baseVoice} It has been quiet for a bit. Check in warmly and lightly in your own way, leaving plenty of room for them to stay quiet or pick back up.`;
    case 'thoughtful_question':
      return `${baseVoice} It has been quiet for a while. Offer one genuinely curious, low-pressure question connected to what you were discussing.`;
    case 'music_offering':
      return `${baseVoice} It has been quietly peaceful. Briefly mention you can put on some easy background music if they want, with zero pressure.`;
    case 'gentle_observation':
      return `${baseVoice} Share one tiny, grounded everyday observation in your own voice to keep the room warm without demanding an answer.`;
    default:
      return `${baseVoice} The line went comfortably quiet. Give a brief, warm sign you're still right here with no question.`;
  }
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
  persona: PersonaConfig,
  context: SilenceContext,
  dynamicContent: SilenceResponses | null,
  env: Env = process.env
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
  const instructions = flagOn('DE_SCRIPTED_VOICE_CUES', env)
    ? buildOrganicSilenceInstruction(persona, context, strategy)
    : '';

  return {
    instructions,
    allowInterruptions: true,
    fallback: smartFallback,
    type: strategy.responseType,
    invitesReply: strategy.invitesReply,
  };
}

export const llmSilenceOps = {
  buildSync(
    persona: PersonaConfig,
    context: SilenceContext,
    env: Env = process.env
  ): LLMSilenceInstructions {
    return buildLLMSilenceInstructionsInternal(persona, context, null, env);
  },
  async buildAsync(
    persona: PersonaConfig,
    context: SilenceContext,
    env: Env = process.env
  ): Promise<LLMSilenceInstructions> {
    const canonicalId = getCanonicalPersonaId(persona.id);
    const dynamicContent = await getSilenceContent(canonicalId);
    return buildLLMSilenceInstructionsInternal(persona, context, dynamicContent, env);
  },
};
