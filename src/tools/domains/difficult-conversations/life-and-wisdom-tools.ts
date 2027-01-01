/**
 * Difficult Conversations — Life Conversations & Wisdom Tools.
 *
 * @module tools/domains/difficult-conversations/life-and-wisdom-tools
 */

import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistKeyMoment, type ToolCtxWithUserData } from '../shared/persistence.js';
import { CONVERSATION_MISTAKES, CONVERSATION_WISDOM } from './frameworks-and-wisdom.js';
import type { LivekitToolFactory } from './index.js';

interface EndOfLifeParams {
  withWhom: string;
  whatToDiscuss: 'wishes' | 'logistics' | 'relationship' | 'all';
  urgency?: string;
  whatHoldsBack?: string;
}

function formatEndOfLifeTopics(whatToDiscuss: EndOfLifeParams['whatToDiscuss']): string {
  let out = '';
  if (whatToDiscuss === 'wishes' || whatToDiscuss === 'all') {
    out += `**Discussing Their Wishes:**\n\nQuestions to explore:\n`;
    out += `- "Have you thought about what you'd want if you couldn't speak for yourself?"\n`;
    out += `- "What matters most to you about how you're cared for?"\n`;
    out += `- "Are there treatments you'd want or not want?"\n`;
    out += `- "Who would you want making decisions if you couldn't?"\n`;
    out += `- "Where would you want to be - home, hospital, etc.?"\n\n`;
  }
  if (whatToDiscuss === 'logistics' || whatToDiscuss === 'all') {
    out += `**Discussing Practical Matters:**\n\nTopics to cover:\n`;
    out += `- Do they have a will? Is it updated?\n`;
    out += `- Do they have advance directives/healthcare proxy?\n`;
    out += `- Where are important documents?\n`;
    out += `- What are their financial accounts? Passwords?\n`;
    out += `- What are their wishes for funeral/memorial?\n\n`;
  }
  if (whatToDiscuss === 'relationship' || whatToDiscuss === 'all') {
    out += `**Discussing the Relationship:**\n\nOften the most important conversations:\n`;
    out += `- "Is there anything you want to tell me?"\n`;
    out += `- "Is there anything you want me to know?"\n`;
    out += `- "Is there anything you need to hear from me?"\n`;
    out += `- "I want you to know [message]" (say what needs to be said)\n`;
    out += `- "Thank you for [gratitude]" (express gratitude)\n\n`;
  }
  return out;
}

function formatEndOfLifeResponse(p: EndOfLifeParams): string {
  let response = `**End-of-Life Conversations**\n\nWith: ${p.withWhom}\nTopic: ${p.whatToDiscuss}\n`;
  if (p.urgency) response += `Urgency: ${p.urgency}\n`;
  if (p.whatHoldsBack) response += `What holds you back: ${p.whatHoldsBack}\n`;
  response += `\n---\n\n**First, let's acknowledge:**\n\nThese conversations are hard. We avoid them because:\n`;
  response += `- Talking about it feels like making it real\n- We don't want to upset them (or ourselves)\n`;
  response += `- We don't know how to start\n- Death is uncomfortable to face\n\n`;
  response += `But here's the thing: **avoiding the conversation doesn't avoid death.**\n`;
  response += `Having these talks is one of the most loving things you can do.\n\n---\n\n`;
  response += formatEndOfLifeTopics(p.whatToDiscuss);
  response += `---\n\n**Starting the conversation:**\n\n`;
  response += `- "I've been thinking about something, and I wanted to talk to you."\n`;
  response += `- "I read something that made me realize we should talk about this."\n`;
  response += `- "I know this is uncomfortable, but I want to make sure I know your wishes."\n`;
  response += `- "I want to make sure we never run out of time to say what matters."\n\n---\n\n`;
  response += `**Remember:**\n- It doesn't have to all happen in one conversation\n`;
  response += `- Start with easier topics and build up\n- They may be relieved you brought it up\n`;
  response += `- Having the conversation is an act of love\n\nWhat part feels hardest? What would you like to practice?`;
  return response;
}

function buildEndOfLifeConversation(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'endOfLifeConversation',
    name: 'End of Life Conversation',
    description: 'Prepare for conversations about death, wishes, and legacy',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'end-of-life', 'death', 'family'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('endOfLifeConversation'),
        parameters: z.object({
          withWhom: z.string().describe('Who they need to talk to'),
          whatToDiscuss: z
            .enum(['wishes', 'logistics', 'relationship', 'all'])
            .describe('What aspects to discuss'),
          urgency: z.enum(['no-rush', 'should-happen-soon', 'urgent']).optional(),
          whatHoldsBack: z.string().optional().describe('What makes this hard'),
        }),
        execute: async (params, { ctx: toolCtx }) => {
          getLogger().info(
            { agentId: ctx.agentId, whatToDiscuss: params.whatToDiscuss },
            'Preparing end-of-life conversation'
          );
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'difficult-conversations',
            type: 'decision',
            summary: `Preparing end-of-life conversation with ${params.withWhom}`,
            emotionalWeight: 'heavy',
            topics: ['end-of-life', 'family', 'difficult-conversations'],
          });
          await Promise.resolve();
          return formatEndOfLifeResponse(params);
        },
      }),
  };
}

function formatMajorAnnouncement(
  announcement: string,
  toWhom: string,
  anticipatedReaction?: string,
  whyItsHard?: string
): string {
  let response = `**Preparing Your Announcement**\n\nWhat you need to share: ${announcement}\nWith: ${toWhom}\n`;
  if (anticipatedReaction) response += `Expected reaction: ${anticipatedReaction}\n`;
  if (whyItsHard) response += `Why it's hard: ${whyItsHard}\n`;
  response += `\n---\n\n**Key truths:**\n\n`;
  response += `- You don't need permission to live your truth\n`;
  response += `- Their reaction is about them, not about you\n`;
  response += `- You can give them time to adjust without taking back your truth\n`;
  response += `- Some relationships might not survive - and that's information\n`;
  response += `- Living authentically is more important than keeping everyone comfortable\n\n---\n\n`;
  response += `**Framework for major announcements:**\n\n`;
  response += `**1. Set the stage**\n"I need to share something important with you. I want you to hear it from me."\n\n`;
  response += `**2. Share the news directly**\nDon't bury the lead. State it clearly.\n"[The announcement]"\n\n`;
  response += `**3. Share what it means to you**\n"This is important to me because [reason]."\n"I've thought about this a lot."\n\n`;
  response += `**4. Acknowledge their experience**\n"I know this might be surprising or hard to hear."\n"I understand if you need time to process."\n\n`;
  response += `**5. State what you need**\n"What I need from you is [need]."\n"I'm not asking for _____, I'm just asking for _____"\n\n`;
  response += `**6. Leave space**\n"Do you have questions?" / "What's coming up for you?"\n\n---\n\n`;
  response += `**If they react poorly:**\n`;
  response += `- "I understand this is hard. I'm not taking it back."\n`;
  response += `- "I hear your concerns. This is still my decision."\n`;
  response += `- "I'd rather you be upset and know the truth than comfortable in a lie."\n`;
  response += `- "Take whatever time you need. I'm here when you're ready to talk more."\n\n`;
  response += `Would you like to practice what you want to say?`;
  return response;
}

function buildMajorAnnouncement(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'majorAnnouncement',
    name: 'Major Announcement',
    description: 'Prepare to share major life news that might be received poorly',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'announcement', 'life-change', 'family'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('majorAnnouncement'),
        parameters: z.object({
          announcement: z.string().describe('What they need to announce'),
          toWhom: z.string().describe('Who they need to tell'),
          anticipatedReaction: z
            .string()
            .optional()
            .describe('How they expect the person to react'),
          whyItsHard: z.string().optional().describe('Why this feels difficult'),
        }),
        execute: async ({ announcement, toWhom, anticipatedReaction, whyItsHard }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Preparing major announcement');
          await Promise.resolve();
          return formatMajorAnnouncement(announcement, toWhom, anticipatedReaction, whyItsHard);
        },
      }),
  };
}

function buildShareConversationWisdom(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'shareConversationWisdom',
    name: 'Share Conversation Wisdom',
    description: 'Share wisdom about difficult conversations',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'wisdom', 'quotes', 'communication'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('shareConversationWisdom'),
        parameters: z.object({
          context: z
            .enum([
              'avoidance',
              'clarity',
              'response',
              'importance',
              'timing',
              'listening',
              'general',
            ])
            .describe('What context they need wisdom for'),
        }),
        execute: async ({ context }) => {
          getLogger().info({ agentId: ctx.agentId, context }, 'Sharing conversation wisdom');
          let response = `**Wisdom for Difficult Conversations**\n\n`;
          const matchingWisdom = CONVERSATION_WISDOM.filter(
            (w) => w.context === context || context === 'general'
          );
          const wisdomToShare =
            matchingWisdom.length > 0 ? matchingWisdom : CONVERSATION_WISDOM.slice(0, 3);
          wisdomToShare.forEach((w) => {
            response += `> "${w.quote}"\n> — ${w.attribution}\n\n`;
          });
          response += `---\n\n**Common Mistakes to Avoid:**\n\n`;
          CONVERSATION_MISTAKES.slice(0, 4).forEach((m) => {
            response += `❌ ${m.mistake}\n✅ ${m.better}\n\n`;
          });
          response += `What resonates with you?`;
          await Promise.resolve();
          return response;
        },
      }),
  };
}

export function createLifeAndWisdomTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [
    buildEndOfLifeConversation(tool),
    buildMajorAnnouncement(tool),
    buildShareConversationWisdom(tool),
  ];
}
