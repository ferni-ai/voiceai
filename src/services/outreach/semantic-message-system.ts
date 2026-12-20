/**
 * Semantic Message System
 *
 * Orchestrates semantic intent classification, relationship-aware phrase
 * selection, natural pause insertion, and SSML formatting across modular
 * helpers under `semantic-message/`.
 *
 * @module services/outreach/semantic-message-system
 */

import { getLogger } from '../../utils/safe-logger.js';
import {
  classifyIntent,
  getTimeContext,
  inferRelationshipStage,
} from './semantic-message/intent-classifier.js';
import { MAIN_MESSAGES } from './semantic-message/main-messages.js';
import {
  CLOSINGS,
  OPENINGS,
  PERSONAL_TOUCHES,
  TRANSITIONS,
} from './semantic-message/phrase-frames.js';
import type {
  CommunicationStyle,
  MemoryContext,
  MessageIntent,
  RelationshipContext,
  SemanticMessage,
  SemanticMessageContext,
} from './semantic-message/types.js';

export type {
  CommunicationStyle,
  MemoryContext,
  MessageIntent,
  RelationshipContext,
  SemanticMessage,
  SemanticMessageContext,
};
export { classifyIntent, getTimeContext, inferRelationshipStage };

const log = getLogger().child({ service: 'semantic-message-system' });

const INTENT_TRANSITIONS: Partial<Record<MessageIntent, string>> = {
  thinking_of_you: 'thinking_of_you',
  check_in: 'check_in',
  just_because: 'no_reason',
  general_greeting: 'reaching_out',
};

function randomChoice<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function fillTemplate(template: string, context: SemanticMessageContext): string {
  return template
    .replace(/\{name\}/g, context.recipient.nickname ?? context.recipient.contactName)
    .replace(/\{sender\}/g, context.sender.preferredName ?? context.sender.userName)
    .replace(/\{timeOfDay\}/g, context.time.timeOfDay.replace('_', ' '));
}

function getOpening(context: SemanticMessageContext): string {
  const { recipient, time, communicationStyle } = context;
  const { stage } = recipient;

  if (
    communicationStyle !== undefined &&
    communicationStyle.greetingPatterns.length > 0 &&
    Math.random() > 0.3
  ) {
    return randomChoice(communicationStyle.greetingPatterns);
  }

  let category = 'default';
  if (time.timeOfDay === 'early_morning' || time.timeOfDay === 'morning') {
    category = 'morning';
  } else if (time.timeOfDay === 'evening' || time.timeOfDay === 'night') {
    category = 'evening';
  }

  if (stage === 'deep' && Math.random() > 0.7) {
    category = 'casual';
  }

  const stageOpenings = OPENINGS[stage];
  const openings = (stageOpenings[category] as string[] | undefined) ?? stageOpenings.default;
  return fillTemplate(randomChoice(openings), context);
}

function getTransition(context: SemanticMessageContext): string | undefined {
  if (Math.random() < 0.3) return undefined;
  const category = INTENT_TRANSITIONS[context.intent];
  if (!category) return undefined;
  const options = TRANSITIONS[category] as string[] | undefined;
  return options && options.length > 0 ? randomChoice(options) : undefined;
}

function getMainMessage(context: SemanticMessageContext): string {
  const messages = MAIN_MESSAGES[context.intent][context.recipient.stage];
  if (messages.length === 0 || messages[0] === '') {
    return context.originalRequest;
  }
  return fillTemplate(randomChoice(messages), context);
}

function getMemoryPersonalTouch(memory?: MemoryContext): string | undefined {
  if (!memory) return undefined;

  if (memory.lastContactDate) {
    const daysSince = Math.floor(
      (Date.now() - memory.lastContactDate.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (daysSince > 14 && Math.random() > 0.5) {
      return randomChoice(PERSONAL_TOUCHES.long_time);
    }
  }
  if ((memory.currentStruggles?.length ?? 0) > 0 && Math.random() > 0.6) {
    return randomChoice(PERSONAL_TOUCHES.recent_struggle);
  }
  if ((memory.recentWins?.length ?? 0) > 0 && Math.random() > 0.6) {
    return randomChoice(PERSONAL_TOUCHES.recent_win);
  }
  return undefined;
}

function getPersonalTouch(context: SemanticMessageContext): string | undefined {
  if (Math.random() < 0.5) return undefined;
  if (context.time.isWeekend && Math.random() > 0.5) {
    return randomChoice(PERSONAL_TOUCHES.weekend);
  }
  if (context.time.isHolidaySeason && Math.random() > 0.5) {
    return randomChoice(PERSONAL_TOUCHES.holiday_season);
  }
  return getMemoryPersonalTouch(context.memory);
}

function getClosing(context: SemanticMessageContext): string {
  const { recipient, isVoicemail, communicationStyle } = context;

  if (
    communicationStyle !== undefined &&
    communicationStyle.closingPatterns.length > 0 &&
    Math.random() > 0.3
  ) {
    return randomChoice(communicationStyle.closingPatterns);
  }

  const stageClosings = CLOSINGS[recipient.stage];
  const category = isVoicemail ? 'voicemail' : 'default';
  const closings = (stageClosings[category] as string[] | undefined) ?? stageClosings.default;
  return fillTemplate(randomChoice(closings), context);
}

function addPauses(message: string): string {
  let formatted = message.replace(/^([^.!?]+[.!?])\s+/, '$1... ');
  formatted = formatted.replace(/([.!?])\s+(?=[A-Z])/g, (match) =>
    Math.random() > 0.7 ? match.replace(/\s+/, '... ') : match
  );
  return formatted;
}

function toSSML(message: string): string {
  return message.replace(/\.\.\./g, '<break time="0.5s"/>');
}

export function generateSemanticMessage(context: SemanticMessageContext): SemanticMessage {
  const startTime = Date.now();
  log.info(
    {
      intent: context.intent,
      relationship: context.recipient.relationship,
      stage: context.recipient.stage,
    },
    'Generating semantic message'
  );

  const opening = getOpening(context);
  const transition = getTransition(context);
  const mainMessage = getMainMessage(context);
  const personalTouch = getPersonalTouch(context);
  const close = getClosing(context);

  const parts = [opening];
  if (transition) parts.push(transition);
  parts.push(mainMessage);
  if (personalTouch) parts.push(personalTouch);
  parts.push(close);

  const message = addPauses(parts.join(' '));
  const ssmlMessage = toSSML(message);
  const componentsUsed = [
    'opening',
    ...(transition ? ['transition'] : []),
    'mainMessage',
    ...(personalTouch ? ['personalTouch'] : []),
    'close',
  ];

  log.info(
    {
      intent: context.intent,
      componentsUsed,
      messageLength: message.length,
      durationMs: Date.now() - startTime,
    },
    'Semantic message generated'
  );

  return {
    message,
    ssmlMessage,
    components: { opening, transition, mainMessage, personalTouch, close },
    metadata: {
      intent: context.intent,
      relationshipStage: context.recipient.stage,
      generationType: 'semantic',
      componentsUsed,
    },
  };
}

export function quickGenerate(
  request: string,
  contactName: string,
  relationship: string,
  senderName: string,
  isVoicemail = false
): SemanticMessage {
  return generateSemanticMessage({
    originalRequest: request,
    intent: classifyIntent(request),
    sender: { userId: 'quick', userName: senderName },
    recipient: {
      contactName,
      relationship,
      stage: inferRelationshipStage(relationship),
    },
    time: getTimeContext(),
    isVoicemail,
  });
}

export default {
  classifyIntent,
  generateSemanticMessage,
  quickGenerate,
  getTimeContext,
  inferRelationshipStage,
};
