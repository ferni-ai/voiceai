/**
 * Draft, Practice, Review & Strategy Tool Handlers
 *
 * Pure formatting and execution logic for Alex's drafting, role-play practice,
 * message review, and stakeholder communication strategy tools.
 *
 * @module tools/domains/communication/coaching/draft-and-strategy-handlers
 */

import { lengthsOf } from '../../../../utils/reply-for-log.js';
import { getLogger } from '../../../../utils/safe-logger.js';
import {
  type ConversationType,
  type MessageFormat,
  type Tone,
  generateBadNews,
  generateBoundary,
  generateConflictResolution,
  generateDeadlineNegotiation,
  generateDecline,
  generateFeedbackMessage,
  generateFollowUpMessage,
  generateGenericDifficult,
  generatePromotionRequest,
  generateRaiseRequest,
} from './draft-generators.js';
import { addressConcern, analyzeMessage } from './tone-and-coaching.js';

function buildDraftAndNote(params: {
  conversationType: ConversationType;
  recipient: string;
  context: string;
  keyPoints: string;
  desiredOutcome: string;
  format: MessageFormat;
  tone: Tone;
}): { draft: string; coachingNote: string } {
  const { conversationType, recipient, context, keyPoints, desiredOutcome, format, tone } = params;

  switch (conversationType) {
    case 'asking_for_raise':
      return {
        draft: generateRaiseRequest({ recipient, context, keyPoints, tone }),
        coachingNote:
          "Key moves here: Lead with value you've delivered, cite specific accomplishments, give a concrete number (not a range), and end with an invitation for dialogue. Don't apologize for asking—you're making a business case.",
      };
    case 'asking_for_promotion':
      return {
        draft: generatePromotionRequest({ recipient, context, keyPoints, tone }),
        coachingNote:
          "Notice I'm framing this as 'already doing the work at that level' rather than 'I want a title.' Asking 'what would you need to see?' puts them in advisor mode instead of gatekeeper mode.",
      };
    case 'giving_feedback':
      return {
        draft: generateFeedbackMessage({ recipient, context, keyPoints, tone, format }),
        coachingNote:
          'Using the SBI framework here: Situation, Behavior, Impact. Facts over feelings. Specific over vague. The goal is information, not accusation.',
      };
    case 'declining_request':
      return {
        draft: generateDecline({ recipient, context, keyPoints, tone, format }),
        coachingNote:
          "Key: 'I can\\'t' is stronger than 'I don\\'t think I can.' Brief explanation, no over-justifying. Offering an alternative shows you're still invested in the outcome.",
      };
    case 'setting_boundary':
      return {
        draft: generateBoundary({ recipient, context, keyPoints, tone, format }),
        coachingNote:
          "Using the Three-Part Assertion: Acknowledge their perspective, state your boundary clearly, invite a path forward. You're not fighting them—you're partnering with them.",
      };
    case 'delivering_bad_news':
      return {
        draft: generateBadNews({ recipient, context, keyPoints, tone, format }),
        coachingNote:
          "Lead with the news—don't bury it. Brief explanation, take responsibility where appropriate, propose solution, offer to discuss. No long preambles.",
      };
    case 'resolving_conflict':
      return {
        draft: generateConflictResolution({ recipient, context, keyPoints, tone, format }),
        coachingNote:
          "The STAR approach: acknowledge their perspective first, share yours without accusation, focus on moving forward. It's not about winning—it's about the relationship.",
      };
    case 'following_up':
      return {
        draft: generateFollowUpMessage({ recipient, context, keyPoints, tone, format }),
        coachingNote:
          'Persistent without pushy. Each follow-up adds value or context. The third follow-up includes a graceful exit—releases pressure while leaving door open.',
      };
    case 'negotiating_deadline':
      return {
        draft: generateDeadlineNegotiation({ recipient, context, keyPoints, tone, format }),
        coachingNote:
          "Acknowledge the deadline matters, be clear about what IS possible, offer alternatives. You're problem-solving together, not making excuses.",
      };
    default:
      return {
        draft: generateGenericDifficult({
          recipient,
          context,
          keyPoints,
          desiredOutcome,
          tone,
          format,
        }),
        coachingNote:
          'General principle: clarity is kindness. Say what you mean, leave room for them to respond, and focus on the relationship, not just this moment.',
      };
  }
}

export function handleDraftDifficultMessage(params: {
  conversationType: ConversationType;
  recipient: string;
  context: string;
  keyPoints: string;
  desiredOutcome: string;
  format: MessageFormat;
  tone: Tone;
}): string {
  getLogger().info(
    {
      conversationType: params.conversationType,
      hasRecipient: !!params.recipient,
      format: params.format,
    },
    '💬 Alex: Coaching on difficult message'
  );

  const { draft, coachingNote } = buildDraftAndNote(params);

  let response = `📝 **Draft for ${params.recipient}** (${params.format})\n\n`;
  response += '---\n';
  response += draft;
  response += '\n---\n\n';
  response += `💡 **Coaching Note:**\n${coachingNote}\n\n`;
  response += `**Questions to consider:**\n`;
  response += `- Does this say what you actually mean?\n`;
  response += `- How might they receive this?\n`;
  response += `- Is there anything you'd want to soften or strengthen?\n\n`;
  response += `Want me to adjust anything?`;

  return response;
}

export function handlePracticeConversation(params: {
  scenario: string;
  otherPerson: string;
  userGoal: string;
  anticipatedChallenges?: string;
}): string {
  const { scenario, otherPerson, userGoal, anticipatedChallenges } = params;
  getLogger().info(lengthsOf({ scenario, otherPerson }), '🎭 Alex: Starting role-play practice');

  let response = `🎭 **Practice Session: ${scenario}**\n\n`;
  response += `I'll play ${otherPerson}. Your goal is: ${userGoal}\n\n`;

  if (anticipatedChallenges) {
    response += `I'll include realistic pushback around: ${anticipatedChallenges}\n\n`;
  }

  response += `**Ground Rules:**\n`;
  response += `- I'll respond like ${otherPerson} might actually respond\n`;
  response += `- After we practice, I'll give you feedback\n`;
  response += `- We can try different approaches\n\n`;
  response += `**Ready?** Start the conversation whenever you are. Just talk to me like you'd talk to ${otherPerson}.`;

  return response;
}

export function handleReviewMessage(params: {
  message: string;
  context: string;
  concern?: string;
}): string {
  const { message, context, concern } = params;
  getLogger().info({ messageLength: message.length }, '📋 Alex: Reviewing message');

  const analysis = analyzeMessage(message);

  let response = `📋 **Message Review**\n\n`;
  response += `**Context:** ${context}\n\n`;

  response += `**What's Working:**\n`;
  for (const strength of analysis.strengths) {
    response += `✅ ${strength}\n`;
  }
  response += '\n';

  if (analysis.suggestions.length > 0) {
    response += `**Suggestions:**\n`;
    for (const suggestion of analysis.suggestions) {
      response += `💡 ${suggestion}\n`;
    }
    response += '\n';
  }

  response += `**Tone:** ${analysis.tone}\n`;
  response += `**Clarity:** ${analysis.clarity}/10\n`;
  response += `**Likely reception:** ${analysis.reception}\n\n`;

  if (concern) {
    response += `**Your concern (${concern}):**\n`;
    response += `${addressConcern(message, concern)}\n\n`;
  }

  response += `Want me to suggest a revision, or does this feel good to send?`;

  return response;
}

export function handlePlanCommunicationStrategy(params: {
  situation: string;
  stakeholders: string;
  goal: string;
  constraints?: string;
  timeline?: string;
}): string {
  const { situation, goal, constraints, timeline } = params;
  getLogger().info(lengthsOf({ situation }), '🎯 Alex: Planning communication strategy');

  let response = `🎯 **Communication Strategy**\n\n`;
  response += `**Situation:** ${situation}\n`;
  response += `**Goal:** ${goal}\n`;
  if (timeline) response += `**Timeline:** ${timeline}\n`;
  response += `\n`;

  response += `**Stakeholder Analysis:**\n`;
  response += `Let's think through each person:\n`;
  response += `- Who needs to know what, and when?\n`;
  response += `- Who might resist, and why?\n`;
  response += `- Who are your allies?\n\n`;

  response += `**Recommended Sequence:**\n`;
  response += `1. **First:** Have the most important/sensitive conversation first (usually the person most affected)\n`;
  response += `2. **Then:** Inform key stakeholders before broader communication\n`;
  response += `3. **Finally:** Broader communication if needed\n\n`;

  if (constraints) {
    response += `**Navigating Constraints:**\n`;
    response += `Given: ${constraints}\n`;
    response += `Consider: timing each conversation to minimize risk and maximize buy-in.\n\n`;
  }

  response += `**Key Messages to Prepare:**\n`;
  response += `- The main message (same core message for everyone)\n`;
  response += `- Tailored framing for each stakeholder\n`;
  response += `- Anticipated questions and your responses\n\n`;

  response += `Want me to help draft specific communications for any of these stakeholders?`;

  return response;
}
