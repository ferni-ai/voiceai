/**
 * Communication Coaching — Drafting, Role-Play, Review & Strategy Tools.
 *
 * @module tools/domains/communication/coaching/draft-and-review-tools
 */

import { z } from 'zod';
import { getLogger } from '../../../../utils/safe-logger.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import type { LivekitToolFactory } from '../communication-coaching.js';
import { formatDifficultMessageDraft } from './draft-generators.js';
import { addressConcern, analyzeMessage } from './tone-and-scripts.js';

type CoachingTool = ReturnType<LivekitToolFactory>;

export interface DraftAndReviewTools extends Record<string, CoachingTool> {
  draftDifficultMessage: CoachingTool;
  practiceConversation: CoachingTool;
  reviewMessage: CoachingTool;
  planCommunicationStrategy: CoachingTool;
}

function buildDraftDifficultMessage(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('draftDifficultMessage'),
    parameters: z.object({
      conversationType: z
        .enum([
          'asking_for_raise',
          'asking_for_promotion',
          'giving_feedback',
          'receiving_feedback',
          'declining_request',
          'setting_boundary',
          'following_up',
          'delivering_bad_news',
          'resolving_conflict',
          'negotiating_deadline',
          'addressing_issue',
          'building_relationship',
          'other',
        ])
        .describe('Type of difficult conversation'),
      recipient: z.string().describe('Who this message is for (name and role)'),
      context: z.string().describe('Background situation - what led to this?'),
      keyPoints: z.string().describe('Main things you want to communicate'),
      desiredOutcome: z.string().describe('What outcome are you hoping for?'),
      format: z
        .enum(['email', 'text', 'slack', 'talking_points', 'script'])
        .default('email')
        .describe('Format of the message'),
      tone: z
        .enum(['formal', 'professional', 'friendly', 'direct', 'diplomatic', 'warm'])
        .default('professional')
        .describe('Desired tone'),
    }),
    execute: async (params) => {
      getLogger().info(
        {
          conversationType: params.conversationType,
          hasRecipient: Boolean(params.recipient),
          format: params.format,
        },
        '💬 Alex: Coaching on difficult message'
      );
      await Promise.resolve();
      return formatDifficultMessageDraft(params);
    },
  });
}

function buildPracticeConversation(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('practiceConversation'),
    parameters: z.object({
      scenario: z.string().describe('What conversation are we practicing?'),
      otherPerson: z.string().describe("Who is Alex playing? (name, role, what they're like)"),
      userGoal: z.string().describe('What does the user want to achieve?'),
      anticipatedChallenges: z
        .string()
        .optional()
        .describe('What objections or pushback to expect'),
    }),
    execute: async ({ scenario, otherPerson, userGoal, anticipatedChallenges }) => {
      getLogger().info({ scenario, otherPerson }, '🎭 Alex: Starting role-play practice');
      await Promise.resolve();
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
    },
  });
}

function buildReviewMessage(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('reviewMessage'),
    parameters: z.object({
      message: z.string().describe('The draft message to review'),
      context: z.string().describe('Background: who is this to, what is the situation'),
      concern: z.string().optional().describe('Specific concern or question about the message'),
    }),
    execute: async ({ message, context, concern }) => {
      getLogger().info({ messageLength: message.length }, '📋 Alex: Reviewing message');
      await Promise.resolve();
      const analysis = analyzeMessage(message);
      let response = `📋 **Message Review**\n\n**Context:** ${context}\n\n**What's Working:**\n`;
      for (const strength of analysis.strengths) response += `✅ ${strength}\n`;
      response += '\n';
      if (analysis.suggestions.length > 0) {
        response += `**Suggestions:**\n`;
        for (const suggestion of analysis.suggestions) response += `💡 ${suggestion}\n`;
        response += '\n';
      }
      response += `**Tone:** ${analysis.tone}\n**Clarity:** ${analysis.clarity}/10\n**Likely reception:** ${analysis.reception}\n\n`;
      if (concern) {
        response += `**Your concern (${concern}):**\n${addressConcern(message, concern)}\n\n`;
      }
      response += `Want me to suggest a revision, or does this feel good to send?`;
      return response;
    },
  });
}

function buildPlanCommunicationStrategy(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('planCommunicationStrategy'),
    parameters: z.object({
      situation: z.string().describe('What is the overall situation?'),
      stakeholders: z.string().describe('Who are the key people involved?'),
      goal: z.string().describe('What is the ultimate outcome you want?'),
      constraints: z
        .string()
        .optional()
        .describe('Any timing, political, or relationship constraints?'),
      timeline: z.string().optional().describe('When does this need to happen?'),
    }),
    execute: async ({ situation, goal, constraints, timeline }) => {
      getLogger().info({ situation }, '🎯 Alex: Planning communication strategy');
      await Promise.resolve();
      let response = `🎯 **Communication Strategy**\n\n**Situation:** ${situation}\n**Goal:** ${goal}\n`;
      if (timeline) response += `**Timeline:** ${timeline}\n`;
      response += `\n**Stakeholder Analysis:**\nLet's think through each person:\n`;
      response += `- Who needs to know what, and when?\n- Who might resist, and why?\n- Who are your allies?\n\n`;
      response += `**Recommended Sequence:**\n`;
      response += `1. **First:** Have the most important/sensitive conversation first (usually the person most affected)\n`;
      response += `2. **Then:** Inform key stakeholders before broader communication\n`;
      response += `3. **Finally:** Broader communication if needed\n\n`;
      if (constraints) {
        response += `**Navigating Constraints:**\nGiven: ${constraints}\n`;
        response += `Consider: timing each conversation to minimize risk and maximize buy-in.\n\n`;
      }
      response += `**Key Messages to Prepare:**\n- The main message (same core message for everyone)\n`;
      response += `- Tailored framing for each stakeholder\n- Anticipated questions and your responses\n\n`;
      response += `Want me to help draft specific communications for any of these stakeholders?`;
      return response;
    },
  });
}

export function createDraftAndReviewTools(tool: LivekitToolFactory): DraftAndReviewTools {
  return {
    draftDifficultMessage: buildDraftDifficultMessage(tool),
    practiceConversation: buildPracticeConversation(tool),
    reviewMessage: buildReviewMessage(tool),
    planCommunicationStrategy: buildPlanCommunicationStrategy(tool),
  };
}
