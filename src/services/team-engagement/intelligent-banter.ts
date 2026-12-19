/**
 * Intelligent Banter Service — context-aware handoff transitions with static fallback.
 *
 * Decomposed into cohesive modules under `./intelligent-banter/`:
 * - `types.ts`: shared banter, profile, and LLM instruction types
 * - `persona-traits.ts`: per-persona trait tables, time-of-day, and relationship profiles
 * - `context-utils.ts`: time/topic/relationship/emotion detection helpers
 * - `banter-phrases.ts`: topic questions, reason acknowledgments, minimal repeat phrases
 * - `template-generator.ts`: deterministic template banter generator + fallback
 * - `llm-instructions.ts`: voice profile tables and LLM prompt-hint helpers
 */

import { getLogger } from '../../utils/safe-logger.js';
import { getArrivingBanter, getHandoffBanter } from './banter.js';
import {
  detectTimeOfDay,
  mapDetectedEmotion,
  mapRelationshipStageLabel,
} from './intelligent-banter/context-utils.js';
import {
  ARRIVING_EMOTIONS,
  ARRIVING_TIME_ENERGY,
  SOFT_OPEN_EMOTIONS,
  buildBanterContextHints,
  resolveBanterRelationshipHint,
  resolvePersonaVoiceProfile,
} from './intelligent-banter/llm-instructions.js';
import type { BanterContext, LLMBanterInstructions } from './intelligent-banter/types.js';

export type * from './intelligent-banter/types.js';
export { detectTimeOfDay } from './intelligent-banter/context-utils.js';
export { getIntelligentBanter } from './intelligent-banter/template-generator.js';

const log = getLogger();

export function buildBanterContext(options: {
  historyTopics?: string[];
  detectedEmotion?: string;
  handoffCount?: number;
  isFirstTimeUser?: boolean;
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'night';
  userName?: string;
  handoffReason?: string;
  totalSessions?: number;
  relationshipStage?: string;
}): BanterContext {
  const currentTopic = options.historyTopics?.at(-1);
  return {
    currentTopic,
    userEmotion: mapDetectedEmotion(options.detectedEmotion),
    handoffCountThisSession: options.handoffCount,
    isFirstTimeUser: options.isFirstTimeUser,
    timeOfDay: options.timeOfDay ?? detectTimeOfDay(),
    userName: options.userName,
    handoffReason: options.handoffReason,
    totalSessions: options.totalSessions,
    relationshipStage: mapRelationshipStageLabel(options.relationshipStage),
  };
}

export function buildLLMSoftOpenInstructions(
  fromPersonaId: string,
  toPersonaId: string,
  context: BanterContext
): LLMBanterInstructions {
  const fromProfile = resolvePersonaVoiceProfile(fromPersonaId);
  const toProfile = resolvePersonaVoiceProfile(toPersonaId);
  const contextLine = buildBanterContextHints(
    context,
    SOFT_OPEN_EMOTIONS,
    'You were just discussing: ',
    'Handoff reason: '
  );
  const brevity =
    (context.handoffCountThisSession ?? 0) > 1
      ? 'This is a repeat handoff this session - be VERY brief (under 8 words).'
      : 'Keep it natural and brief (1-2 short sentences max).';
  const timeHint = context.timeOfDay === 'night' ? "It's late - gentle energy." : '';
  const relationshipHint = resolveBanterRelationshipHint(
    context.relationshipStage,
    'You have a deep relationship - be warm and familiar.',
    'This is a newer relationship - be welcoming but not overly familiar.'
  );

  const instructions = `You are ${fromProfile.name}. You're handing off to ${toProfile.name}.

${contextLine}
${timeHint} ${relationshipHint}

Generate a brief, natural transition phrase. ${brevity}

Respond with ONLY your transition phrase as plain text. No JSON. No quotes. Just speak naturally.`;

  const fallback = getHandoffBanter(fromPersonaId, toPersonaId) ?? `Let me get ${toProfile.name}.`;
  return { instructions, allowInterruptions: false, fallback, type: 'soft_open' };
}

export function buildLLMArrivingInstructions(
  toPersonaId: string,
  fromPersonaId: string,
  context: BanterContext
): LLMBanterInstructions {
  const toProfile = resolvePersonaVoiceProfile(toPersonaId);
  const fromProfile = resolvePersonaVoiceProfile(fromPersonaId);
  const contextLine = buildBanterContextHints(
    context,
    ARRIVING_EMOTIONS,
    'They were just discussing: ',
    'You were called in for: '
  );
  const nameHint =
    context.userName !== undefined && context.userName !== ''
      ? `Their name is ${context.userName}.`
      : '';
  const brevity =
    (context.handoffCountThisSession ?? 0) > 1
      ? 'This is a repeat handoff - be VERY brief (just "Hey!" or "What\'s up?" level).'
      : 'Keep it brief but warm (1-2 short sentences).';
  const timeHint =
    context.timeOfDay !== undefined ? (ARRIVING_TIME_ENERGY[context.timeOfDay] ?? '') : '';
  const relationshipHint = resolveBanterRelationshipHint(
    context.relationshipStage,
    'You have a deep relationship - be warm.',
    'Newer relationship - be welcoming and open.'
  );

  const instructions = `You are ${toProfile.name}. You just arrived from ${fromProfile.name}'s handoff.

${nameHint}
${contextLine}
${timeHint} ${relationshipHint}

Generate a brief, natural greeting. ${brevity}

Respond with ONLY your greeting as plain text. No JSON. No quotes. Just speak naturally.`;

  const fallback = getArrivingBanter(toPersonaId, fromPersonaId) ?? "Hey! What's up?";
  return { instructions, allowInterruptions: true, fallback, type: 'arriving' };
}

export function getLLMDrivenBanter(
  fromPersonaId: string,
  toPersonaId: string,
  context: BanterContext = {}
): { softOpen: LLMBanterInstructions; arriving: LLMBanterInstructions } {
  const enrichedContext: BanterContext = {
    ...context,
    timeOfDay: context.timeOfDay ?? detectTimeOfDay(),
  };

  log.debug(
    {
      from: fromPersonaId,
      to: toPersonaId,
      topic: context.currentTopic,
      emotion: context.userEmotion,
      time: enrichedContext.timeOfDay,
      relationship: context.relationshipStage,
    },
    '🎭 Building LLM-driven banter instructions'
  );

  return {
    softOpen: buildLLMSoftOpenInstructions(fromPersonaId, toPersonaId, enrichedContext),
    arriving: buildLLMArrivingInstructions(toPersonaId, fromPersonaId, enrichedContext),
  };
}
