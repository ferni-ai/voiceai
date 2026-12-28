/**
 * Personalization Engine
 *
 * Extracted from persona-voice-generator.ts. Handles message generation
 * in each persona's unique voice for text, email, and orchestrated outreach.
 *
 * @module PersonalizationEngine
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { AgentId } from '../../agent-bus.js';
import { autoFixViolations, quickValidate } from '../../brand/index.js';
import {
  personaOutreachVoices,
  getPersonaOutreachVoice,
  selectPhrase,
} from './persona-voices.js';
import { generateCallOpening, generateVoicemailMessage } from './voice-adapter.js';

export { personaOutreachVoices, getPersonaOutreachVoice };

export type OutreachChannel = 'sms' | 'email' | 'call' | 'voice_message' | 'push';

export type OutreachTone =
  | 'celebratory'
  | 'supportive'
  | 'encouraging'
  | 'casual'
  | 'informative'
  | 'urgent';

type EngagementRelationshipStage = 'new' | 'building' | 'established' | 'deep';
export type { EngagementRelationshipStage as RelationshipStage };

export interface PersonaOutreachVoice {
  personaId: AgentId;
  displayName: string;
  tone: {
    default: string;
    energy: 'calm' | 'warm' | 'enthusiastic' | 'grounded';
    formality: 'casual' | 'friendly' | 'professional';
  };
  signaturePhrases: {
    greeting: string[];
    thinkingOfYou: string[];
    celebration: string[];
    encouragement: string[];
    closing: string[];
  };
  textStyle: {
    length: 'short' | 'medium' | 'long';
    emojiUse: 'none' | 'minimal' | 'moderate' | 'expressive';
    preferredEmoji: string[];
  };
  emailStyle: {
    tone: string;
    structure: string;
    signature: string;
  };
  callStyle: {
    opening: string;
    pacing: string;
    allowsSilence: boolean;
    voicemailStyle: string;
  };
  naturalTopics: string[];
  avoidTopics: string[];
}

export interface OutreachContext {
  userId: string;
  userName: string;
  preferredName?: string;
  relationshipStage: EngagementRelationshipStage;
  trigger: {
    type: string;
    reason: string;
    urgency: 'low' | 'medium' | 'high' | 'urgent';
  };
  context: {
    recentTopics?: string[];
    recentWins?: string[];
    currentStruggles?: string[];
    upcomingEvents?: string[];
    emotionalState?: string;
    lastConversationSummary?: string;
  };
  commitment?: string;
  milestone?: string;
  goal?: string;
  event?: string;
}

export interface GeneratedOutreach {
  channel: OutreachChannel;
  persona: AgentId;
  message: string;
  subject?: string;
  voicemailMessage?: string;
  tone: OutreachTone;
  metadata: {
    relationshipStage: EngagementRelationshipStage;
    triggerType: string;
    generatedAt: Date;
  };
}

const log = getLogger().child({ service: 'personalization-engine' });

/** Get appropriate emoji based on persona and tone */
function getEmoji(voice: PersonaOutreachVoice, tone: OutreachTone): string {
  if (voice.textStyle.emojiUse === 'none') return '';
  const { preferredEmoji } = voice.textStyle;
  if (preferredEmoji.length === 0) return '';
  const emojiIndex = {
    celebratory: 0, supportive: 1, encouraging: 2, casual: 3, informative: 0, urgent: 0,
  };
  const idx = emojiIndex[tone] % preferredEmoji.length;
  return preferredEmoji[idx];
}

/** Adjust message based on relationship stage */
function adjustForRelationship(
  message: string,
  _voice: PersonaOutreachVoice,
  stage: EngagementRelationshipStage,
  context: OutreachContext
): string {
  const name = context.preferredName || context.userName;
  switch (stage) {
    case 'new':
      return message
        .replace(/^Hey!/, `Hi ${name}!`)
        .replace(/^Hey there/, `Hi ${name}`)
        .replace(/Got a minute\?/, 'I hope this is okay to reach out.')
        .replace(/Quick check-in/, `I wanted to follow up`);
    case 'building':
      return message.replace(/^Hey!/, `Hey ${name}!`);
    case 'established':
      return message;
    case 'deep':
      return message
        .replace(/^Hey!/, `Hey ${name}!`)
        .replace(/How are you\?/, 'How are you *really*?');
    default:
      return message;
  }
}

// ============================================================================
// TEXT MESSAGE GENERATION
// ============================================================================

/** Generate a text message in persona voice */
export function generateTextMessage(
  personaId: string,
  context: OutreachContext,
  tone: OutreachTone
): string {
  const voice = getPersonaOutreachVoice(personaId);
  const emoji = getEmoji(voice, tone);
  let message = '';

  switch (context.trigger.type) {
    case 'commitment_check':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${emoji ? `${emoji} ` : ''}How did it go with ${context.commitment || 'what you planned'}? ${selectPhrase(voice.signaturePhrases.encouragement)}`;
      break;
    case 'emotional_support':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${selectPhrase(voice.signaturePhrases.thinkingOfYou)}. How are you doing today? ${selectPhrase(voice.signaturePhrases.closing)}.`;
      break;
    case 'celebration':
      message = `${selectPhrase(voice.signaturePhrases.greeting)}! ${emoji ? `${emoji} ` : ''}${selectPhrase(voice.signaturePhrases.celebration)} ${context.milestone || context.goal || 'This achievement'} is huge!`;
      break;
    case 'milestone_approaching':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${context.event || context.milestone} is coming up! ${selectPhrase(voice.signaturePhrases.encouragement)}`;
      break;
    case 'reengagement':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${selectPhrase(voice.signaturePhrases.thinkingOfYou)}. ${emoji ? `${emoji} ` : ''}No agenda - just wanted you to know I'm here.`;
      break;
    case 'thinking_of_you':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${selectPhrase(voice.signaturePhrases.thinkingOfYou)}. ${emoji ? `${emoji} ` : ''}Hope your day is going well!`;
      break;
    case 'habit_check':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${emoji ? `${emoji} ` : ''}${selectPhrase(voice.signaturePhrases.thinkingOfYou)} ${selectPhrase(voice.signaturePhrases.encouragement)}`;
      break;
    case 'pattern_acknowledgment':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${emoji ? `${emoji} ` : ''}I noticed ${context.trigger.reason || 'a pattern'}. Just checking in.`;
      break;
    case 'anniversary':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${emoji ? `${emoji} ` : ''}${context.milestone || 'Today marks a milestone'}. I wanted to acknowledge that. ${selectPhrase(voice.signaturePhrases.closing)}.`;
      break;
    case 'streak_celebration':
      message = `${selectPhrase(voice.signaturePhrases.greeting)}! ${emoji ? `${emoji} ` : ''}${context.milestone || 'Your streak'} - that's incredible! ${selectPhrase(voice.signaturePhrases.celebration)}`;
      break;
    case 'goal_progress':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${emoji ? `${emoji} ` : ''}You're making real progress on ${context.goal || 'your goal'}. ${selectPhrase(voice.signaturePhrases.encouragement)}`;
      break;
    case 'streak_at_risk':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} Quick check-in on ${context.commitment || context.goal || 'your streak'}. No pressure - just here if you need a boost. ${emoji || ''}`;
      break;
    case 'concern_check':
      message = `${selectPhrase(voice.signaturePhrases.greeting)} Been thinking about you. How are you doing today? ${selectPhrase(voice.signaturePhrases.closing)}.`;
      break;
    default:
      message = `${selectPhrase(voice.signaturePhrases.greeting)} ${selectPhrase(voice.signaturePhrases.thinkingOfYou)}. ${selectPhrase(voice.signaturePhrases.closing)}.`;
  }

  message = adjustForRelationship(message, voice, context.relationshipStage, context);

  if (context.context.recentTopics && context.context.recentTopics.length > 0) {
    const topic = context.context.recentTopics[0];
    message = message.replace('what you planned', topic);
  }

  return message;
}

// ============================================================================
// EMAIL GENERATION
// ============================================================================

/** Generate an email in persona voice */
export function generateEmailMessage(
  personaId: string,
  context: OutreachContext,
  tone: OutreachTone
): { subject: string; body: string } {
  const voice = getPersonaOutreachVoice(personaId);
  const name = context.preferredName || context.userName;
  let subject = '';
  let body = '';

  switch (context.trigger.type) {
    case 'celebration':
      subject = `🎉 ${context.milestone || 'You did it!'}`;
      body = `Hey ${name},\n\n${selectPhrase(voice.signaturePhrases.celebration)}\n\n${context.milestone || 'This achievement'} is something to be proud of. I wanted to take a moment to acknowledge how far you've come.\n\n${context.context.lastConversationSummary ? `Remember when ${context.context.lastConversationSummary}? Look at you now!\n\n` : ''}${selectPhrase(voice.signaturePhrases.closing)},\n\n${voice.emailStyle.signature}`;
      break;
    case 'emotional_support':
      subject = `Thinking of you`;
      body = `Hey ${name},\n\n${selectPhrase(voice.signaturePhrases.thinkingOfYou)}.\n\nI know things have been ${context.context.emotionalState || 'a lot lately'}. I just wanted you to know that I'm here whenever you need to talk.\n\nNo pressure to respond - just wanted you to know you're not alone.\n\n${selectPhrase(voice.signaturePhrases.closing)},\n\n${voice.emailStyle.signature}`;
      break;
    case 'reengagement':
      subject = `Hey ${name}! Just checking in`;
      body = `Hey ${name},\n\nIt's been a little while! ${selectPhrase(voice.signaturePhrases.thinkingOfYou)}.\n\nHow are things going? I'd love to hear what's been happening in your world.\n\nNo pressure - just wanted you to know the door is always open.\n\n${selectPhrase(voice.signaturePhrases.closing)},\n\n${voice.emailStyle.signature}`;
      break;
    case 'thinking_of_you':
      subject = `A quick note`;
      body = `Hey ${name},\n\nNo agenda with this email - ${selectPhrase(voice.signaturePhrases.thinkingOfYou).toLowerCase()}.\n\n${context.context.recentTopics && context.context.recentTopics.length > 0 ? `How's ${context.context.recentTopics[0]} going? I'd love to hear an update when you have time.\n\n` : `Hope life is treating you well. Would love to catch up sometime.\n\n`}${selectPhrase(voice.signaturePhrases.closing)},\n\n${voice.emailStyle.signature}`;
      break;
    default:
      subject = `Check-in from ${voice.displayName}`;
      body = `Hey ${name},\n\n${selectPhrase(voice.signaturePhrases.thinkingOfYou)}.\n\n${context.trigger.reason}\n\n${selectPhrase(voice.signaturePhrases.closing)},\n\n${voice.emailStyle.signature}`;
  }

  return { subject, body };
}

// ============================================================================
// MAIN OUTREACH GENERATOR
// ============================================================================

/**
 * The call and voice_message branches used a bare require(), which throws
 * under ESM, so in prod they have never produced a message: every such
 * decision threw. Until REQUIRE_FIX_OUTREACH=on they still throw, so no call
 * or voicemail outreach can start being sent just because this now works.
 */
export function isRequireFixOutreachOn(): boolean {
  return process.env.REQUIRE_FIX_OUTREACH === 'on';
}

/** Greeting outreach by name instead of "there"; separate from the call gate. */
export function isRequireFixOutreachNameOn(): boolean {
  return process.env.REQUIRE_FIX_OUTREACH_NAME === 'on';
}

function assertVoiceOutreachOn(channel: OutreachChannel): void {
  if (!isRequireFixOutreachOn()) {
    throw new Error(`${channel} outreach generation is off (REQUIRE_FIX_OUTREACH)`);
  }
}

/** Generate complete outreach package for a channel */
export function generateOutreach(
  personaId: string,
  context: OutreachContext,
  channel: OutreachChannel,
  tone: OutreachTone = 'casual'
): GeneratedOutreach {
  let voicemailMessage: string | undefined;
  let message = '';
  let subject: string | undefined;

  switch (channel) {
    case 'sms':
      message = generateTextMessage(personaId, context, tone);
      break;
    case 'email': {
      const email = generateEmailMessage(personaId, context, tone);
      message = email.body;
      subject = email.subject;
      break;
    }
    case 'call': {
      assertVoiceOutreachOn(channel);
      message = generateCallOpening(personaId, context);
      voicemailMessage = generateVoicemailMessage(personaId, context, tone);
      break;
    }
    case 'voice_message': {
      assertVoiceOutreachOn(channel);
      message = generateVoicemailMessage(personaId, context, tone);
      break;
    }
    default:
      message = generateTextMessage(personaId, context, tone);
  }

  // Brand validation
  const brandCheck = quickValidate(message);
  let finalMessage = message;
  let finalSubject = subject;

  if (brandCheck.hasBannedContent) {
    log.warn({ personaId, channel, issues: brandCheck.issues }, 'Outreach message had brand violations, auto-fixing');
    const { fixed } = autoFixViolations(message);
    finalMessage = fixed;
  }

  if (subject) {
    const subjectCheck = quickValidate(subject);
    if (subjectCheck.hasBannedContent) {
      const { fixed } = autoFixViolations(subject);
      finalSubject = fixed;
    }
  }

  log.debug({ personaId, channel, tone, triggerType: context.trigger.type, relationshipStage: context.relationshipStage, messageLength: finalMessage.length, brandCompliant: !brandCheck.hasBannedContent }, 'Generated outreach message');

  return {
    channel,
    persona: personaId as AgentId,
    message: finalMessage,
    subject: finalSubject,
    voicemailMessage,
    tone,
    metadata: {
      relationshipStage: context.relationshipStage,
      triggerType: context.trigger.type,
      generatedAt: new Date(),
    },
  };
}
