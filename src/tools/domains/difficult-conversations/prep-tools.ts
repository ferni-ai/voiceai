/**
 * Difficult Conversations — Preparation Tools.
 *
 * @module tools/domains/difficult-conversations/prep-tools
 */

import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistTrackedItem, type ToolCtxWithUserData } from '../shared/persistence.js';
import { CONVERSATION_TYPES, CONVERSATION_WISDOM } from './frameworks-and-wisdom.js';
import type { LivekitToolFactory } from './index.js';

interface PrepParams {
  conversationType: string;
  withWhom: string;
  whatAbout: string;
  whatTheyFear?: string;
  whatTheyHope?: string;
}

function formatPrepResponse(p: PrepParams): string {
  const types: Record<string, (typeof CONVERSATION_TYPES)['boundary']> = CONVERSATION_TYPES;
  const typeInfo = types[p.conversationType] ?? CONVERSATION_TYPES.boundary;

  let response = `**Preparing for a Difficult Conversation**\n\n`;
  response += `**Type:** ${typeInfo.name}\n`;
  response += `**With:** ${p.withWhom}\n`;
  response += `**About:** ${p.whatAbout}\n\n`;
  if (p.whatTheyFear) response += `**You're afraid of:** ${p.whatTheyFear}\n`;
  if (p.whatTheyHope) response += `**You hope for:** ${p.whatTheyHope}\n`;
  response += `\n---\n\n`;

  response += `**First, let's acknowledge:**\n\n`;
  response += `This conversation matters to you, or you wouldn't be preparing for it. `;
  response += `The fact that it's hard doesn't mean you should avoid it - `;
  response += `often the hardest conversations are the most important.\n\n`;

  response += `**Common fears with ${typeInfo.name.toLowerCase()}:**\n`;
  typeInfo.common_fears.forEach((fear) => {
    response += `- ${fear}\n`;
  });
  response += `\nThese fears are normal. Let's work with them, not against them.\n\n---\n\n`;

  response += `**Key principles:**\n`;
  typeInfo.key_principles.forEach((principle) => {
    response += `- ${principle}\n`;
  });
  response += `\n---\n\n`;

  response += `**Preparation questions:**\n\n`;
  response += `1. **What's your intention?** (Not what you want to SAY, but what outcome you want)\n`;
  response += `2. **What's the core message?** (If they only hear one thing, what should it be?)\n`;
  response += `3. **What do you want them to understand?** (About your experience, not their behavior)\n`;
  response += `4. **What's the best time/place?** (Private, when neither of you is stressed)\n`;
  response += `5. **How might they respond?** (Best case, worst case, likely case)\n\n`;
  response += `Would you like to work through a framework for this conversation, or practice what you might say?`;
  return response;
}

function buildPrepareHardConversation(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'prepareHardConversation',
    name: 'Prepare Hard Conversation',
    description: 'Plan and prepare for a difficult conversation',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'preparation', 'planning', 'communication'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('prepareHardConversation'),
        parameters: z.object({
          conversationType: z
            .enum([
              'boundary',
              'repair',
              'needs',
              'truth',
              'ending',
              'life_change',
              'end_of_life',
              'other',
            ])
            .describe('Type of difficult conversation'),
          withWhom: z.string().describe('Who they need to talk to'),
          whatAbout: z.string().describe('What the conversation is about'),
          whatTheyFear: z.string().optional().describe("What they're afraid might happen"),
          whatTheyHope: z.string().optional().describe('What outcome they hope for'),
        }),
        execute: async (params, { ctx: toolCtx }) => {
          getLogger().info(
            { agentId: ctx.agentId, conversationType: params.conversationType },
            'Preparing hard conversation'
          );
          persistTrackedItem(toolCtx as ToolCtxWithUserData, {
            domain: 'difficult-conversations',
            itemType: 'conversation_prep',
            item: {
              conversationType: params.conversationType,
              withWhom: params.withWhom,
              whatAbout: params.whatAbout.substring(0, 100),
            },
            importance: 'medium',
          });
          await Promise.resolve();
          return formatPrepResponse(params);
        },
      }),
  };
}

function formatClarifyIntention(whatTheyWantToSay: string, whyItMatters?: string): string {
  let response = `**Clarifying Your Intention**\n\n`;
  response += `You want to say: "${whatTheyWantToSay}"\n`;
  if (whyItMatters) response += `Why it matters: ${whyItMatters}\n`;
  response += `\n---\n\n**The Intention Check**\n\n`;
  response += `Before any hard conversation, get clear on what you actually want.\n\n`;
  response += `**Ask yourself:**\n\n`;
  response += `**1. What's the outcome you want?**\n`;
  response += `Not what you want to say - what you want to RESULT from saying it.\n`;
  response += `- Do you want them to change behavior?\n`;
  response += `- Do you want to feel heard?\n`;
  response += `- Do you want to set a boundary?\n`;
  response += `- Do you want closure?\n`;
  response += `- Do you want them to understand something?\n\n`;
  response += `**2. Is your intention "toward" or "against"?**\n`;
  response += `- Toward: Building understanding, connection, resolution\n`;
  response += `- Against: Winning, punishing, proving a point\n`;
  response += `"Against" intentions usually backfire.\n\n`;
  response += `**3. Do you want to be right, or do you want to be effective?**\n`;
  response += `Sometimes we have to choose. Being "right" doesn't always get results.\n\n`;
  response += `**4. What's your part in this?**\n`;
  response += `Even if they're 90% "wrong," what's your 10%? Owning your part disarms defensiveness.\n\n`;
  response += `**5. What's the minimum viable outcome?**\n`;
  response += `If they can't give you everything, what's the least you need?\n\n---\n\n`;

  const wisdom = CONVERSATION_WISDOM.find((w) => w.context === 'clarity');
  if (wisdom) {
    response += `> "${wisdom.quote}"\n> — ${wisdom.attribution}\n\n`;
  }
  response += `Based on these questions, what's your real intention?`;
  return response;
}

function buildClarifyIntention(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'clarifyIntention',
    name: 'Clarify Intention',
    description: 'Get clear on the real purpose of the conversation',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'intention', 'clarity', 'purpose'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('clarifyIntention'),
        parameters: z.object({
          whatTheyWantToSay: z.string().describe('What they want to say'),
          whyItMatters: z.string().optional().describe('Why this conversation matters'),
        }),
        execute: async ({ whatTheyWantToSay, whyItMatters }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Clarifying intention');
          await Promise.resolve();
          return formatClarifyIntention(whatTheyWantToSay, whyItMatters);
        },
      }),
  };
}

function formatAnticipateResponses(
  conversation: string,
  personDescription?: string,
  pastPatterns?: string
): string {
  let response = `**Anticipating Responses**\n\n`;
  response += `Conversation about: ${conversation}\n`;
  if (personDescription) response += `This person is: ${personDescription}\n`;
  if (pastPatterns) response += `Past patterns: ${pastPatterns}\n`;
  response += `\n---\n\n**Preparing for different responses:**\n\n`;
  response += `**1. Best case response:**\nThey hear you, understand, and respond constructively.\n`;
  response += `_Your response:_ Appreciation, continue dialogue\n\n`;
  response += `**2. Defensive response:**\nThey get defensive, make excuses, turn it back on you.\n`;
  response += `_Your response:_ "I'm not trying to attack you. I want to understand each other."\n\n`;
  response += `**3. Dismissive response:**\nThey minimize, brush off, or refuse to engage.\n`;
  response += `_Your response:_ "This is important to me. I need us to have this conversation."\n\n`;
  response += `**4. Emotional response:**\nThey cry, get angry, or shut down.\n`;
  response += `_Your response:_ Pause, acknowledge feelings, offer to continue later if needed.\n\n`;
  response += `**5. Attacking response:**\nThey attack you, bring up past issues, escalate.\n`;
  response += `_Your response:_ "I want to hear your perspective, AND I won't continue if we're attacking each other."\n\n`;
  response += `**6. Surprising response:**\nThey share something you didn't know that changes things.\n`;
  response += `_Your response:_ Listen. Be willing to adjust your perspective.\n\n---\n\n`;
  response += `**Key reminder:**\nYou can't control their response. You can only control:\n`;
  response += `- Your intention\n- Your words\n- Your reaction to their response\n- Whether to continue or pause\n\n`;
  response += `Which response are you most worried about?`;
  return response;
}

function buildAnticipateResponses(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'anticipateResponses',
    name: 'Anticipate Responses',
    description: 'Prepare for how the other person might respond',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'anticipation', 'preparation', 'responses'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('anticipateResponses'),
        parameters: z.object({
          conversation: z.string().describe('What the conversation is about'),
          personDescription: z.string().optional().describe('What the person is like'),
          pastPatterns: z.string().optional().describe("How they've responded in the past"),
        }),
        execute: async ({ conversation, personDescription, pastPatterns }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Anticipating responses');
          await Promise.resolve();
          return formatAnticipateResponses(conversation, personDescription, pastPatterns);
        },
      }),
  };
}

export function createPrepTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [
    buildPrepareHardConversation(tool),
    buildClarifyIntention(tool),
    buildAnticipateResponses(tool),
  ];
}
