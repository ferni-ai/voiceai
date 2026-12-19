/**
 * Template-based context-aware handoff banter generator with static fallback.
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { getArrivingBanter, getHandoffBanter } from '../banter.js';
import {
  getMinimalArrival,
  getMinimalHandoff,
  getReasonAcknowledgment,
  getTopicQuestion,
} from './banter-phrases.js';
import { detectRelationshipStage, detectTimeOfDay, detectTopicCategory } from './context-utils.js';
import {
  PERSONA_BANTER_TRAITS,
  RELATIONSHIP_PROFILES,
  TIME_ENERGY,
  getPersonaFirstName,
} from './persona-traits.js';
import type { BanterContext, IntelligentBanterResult, PersonaBanterTrait } from './types.js';

const log = getLogger();

function buildOpeningPhrase(
  traits: PersonaBanterTrait,
  toPersonaId: string,
  topicCategory: string,
  context: BanterContext,
  isRepeatHandoff: boolean
): string {
  const personaName = getPersonaFirstName(toPersonaId);
  const reasonPhrase = traits.reasonPhrases[topicCategory] ?? '';
  const hasReason =
    context.handoffReason !== undefined && context.handoffReason !== '' && !isRepeatHandoff;
  return hasReason && reasonPhrase !== '' ? `${personaName}! ${reasonPhrase}` : `${personaName}!`;
}

function getEmotionModifier(traits: PersonaBanterTrait, context: BanterContext): string | null {
  const emotionKey = context.userEmotion ?? 'default';
  if (emotionKey !== 'stressed' && emotionKey !== 'negative') return null;
  const mod = traits.emotionModifiers[emotionKey];
  return mod !== undefined && mod !== '' ? mod : null;
}

function getTimeModifier(
  traits: PersonaBanterTrait,
  context: BanterContext,
  relationshipStage: string,
  isRepeatHandoff: boolean
): string | null {
  const relationshipProfile = RELATIONSHIP_PROFILES[relationshipStage] ?? RELATIONSHIP_PROFILES.new;
  const { timeOfDay } = context;
  if (relationshipProfile?.warmth !== 'intimate' || isRepeatHandoff) return null;
  if (timeOfDay !== 'morning' && timeOfDay !== 'night') return null;
  const mod = traits.timeModifiers[timeOfDay];
  return mod !== undefined && mod !== '' ? mod : null;
}

function getDeepWarmthModifier(
  traits: PersonaBanterTrait,
  context: BanterContext,
  relationshipStage: string,
  isRepeatHandoff: boolean
): string | null {
  if (relationshipStage !== 'deep' || isRepeatHandoff) return null;
  const timeProfile = TIME_ENERGY[context.timeOfDay ?? 'afternoon'] ?? TIME_ENERGY.afternoon;
  if (timeProfile?.energy === 'low') return null;
  const warmth = traits.relationshipWarmth[relationshipStage];
  return warmth !== undefined && warmth !== '' && Math.random() < 0.3 ? warmth : null;
}

function collectSoftOpenModifiers(
  traits: PersonaBanterTrait,
  context: BanterContext,
  relationshipStage: string,
  isRepeatHandoff: boolean
): string[] {
  return [
    getEmotionModifier(traits, context),
    getTimeModifier(traits, context, relationshipStage, isRepeatHandoff),
    getDeepWarmthModifier(traits, context, relationshipStage, isRepeatHandoff),
  ].filter((part): part is string => part !== null);
}

function generateSoftOpenBanter(
  fromPersonaId: string,
  toPersonaId: string,
  context: BanterContext
): string | null {
  const traits = PERSONA_BANTER_TRAITS[fromPersonaId];
  if (traits === undefined) return null;

  const handoffCount = context.handoffCountThisSession ?? 0;
  if (handoffCount > 2) return getMinimalHandoff(toPersonaId);

  const relationshipStage = detectRelationshipStage(context);
  const topicCategory = detectTopicCategory(context.currentTopic, context.handoffReason);
  const isRepeatHandoff = handoffCount > 0;
  const parts: string[] = [
    buildOpeningPhrase(traits, toPersonaId, topicCategory, context, isRepeatHandoff),
  ];

  const topicPhrase = traits.topicPhrases[topicCategory];
  if (
    topicPhrase !== undefined &&
    topicPhrase !== '' &&
    topicPhrase !== "They've got you." &&
    !isRepeatHandoff
  ) {
    parts.push(topicPhrase);
  }

  parts.push(...collectSoftOpenModifiers(traits, context, relationshipStage, isRepeatHandoff));
  return parts.join(' ').trim();
}

function generateArrivingBanter(toPersonaId: string, context: BanterContext): string {
  const handoffCount = context.handoffCountThisSession ?? 0;
  const timeProfile = TIME_ENERGY[context.timeOfDay ?? 'afternoon'] ?? TIME_ENERGY.afternoon;
  const topicCategory = detectTopicCategory(context.currentTopic, context.handoffReason);

  if (handoffCount > 2) return getMinimalArrival(toPersonaId, topicCategory);

  const parts: string[] = [timeProfile?.greeting ?? 'Hey!'];
  if (context.handoffReason !== undefined && context.handoffReason !== '' && handoffCount === 0) {
    const ack = getReasonAcknowledgment(toPersonaId, context.handoffReason);
    parts.push(ack ?? getTopicQuestion(toPersonaId, topicCategory));
  } else {
    parts.push(getTopicQuestion(toPersonaId, topicCategory));
  }
  return parts.join(' ').trim();
}

export function getIntelligentBanter(
  fromPersonaId: string,
  toPersonaId: string,
  context: BanterContext = {}
): IntelligentBanterResult {
  const enrichedContext: BanterContext = {
    ...context,
    timeOfDay: context.timeOfDay ?? detectTimeOfDay(),
  };

  try {
    const softOpen = generateSoftOpenBanter(fromPersonaId, toPersonaId, enrichedContext);
    const arriving = generateArrivingBanter(toPersonaId, enrichedContext);

    if (softOpen !== null && softOpen !== '' && arriving !== '') {
      const topicCategory = detectTopicCategory(context.currentTopic, context.handoffReason);
      const relationshipStage = detectRelationshipStage(enrichedContext);

      log.debug(
        {
          from: fromPersonaId,
          to: toPersonaId,
          topic: topicCategory,
          emotion: context.userEmotion,
          time: enrichedContext.timeOfDay,
          relationship: relationshipStage,
          handoffCount: context.handoffCountThisSession,
        },
        '🎭 Generated intelligent banter'
      );

      return {
        softOpenBanter: softOpen,
        arrivingBanter: arriving,
        wasIntelligent: true,
        contextUsed: {
          topic: topicCategory !== 'default' ? topicCategory : undefined,
          emotion: context.userEmotion,
          timeOfDay: enrichedContext.timeOfDay,
          relationshipDepth: relationshipStage,
          handoffReason: context.handoffReason,
        },
      };
    }
  } catch (err) {
    log.warn({ error: String(err) }, 'Intelligent banter generation failed, using fallback');
  }

  return {
    softOpenBanter:
      getHandoffBanter(fromPersonaId, toPersonaId) ??
      `Let me get ${getPersonaFirstName(toPersonaId)}.`,
    arrivingBanter: getArrivingBanter(toPersonaId, fromPersonaId) ?? "Hey! What's up?",
    wasIntelligent: false,
  };
}
