/**
 * Difficult Conversations — Relationship Repair & Amends Tools.
 *
 * @module tools/domains/difficult-conversations/repair-tools
 */

import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistKeyMoment, type ToolCtxWithUserData } from '../shared/persistence.js';
import type { LivekitToolFactory } from './index.js';

interface RuptureParams {
  whatHappened: string;
  relationship: string;
  theirPart?: string;
  yourPart?: string;
  whatTheyWant?: string;
}

function formatRepairRupture(p: RuptureParams): string {
  let response = `**Repairing a Rupture**\n\nWhat happened: ${p.whatHappened}\nRelationship: ${p.relationship}\n`;
  if (p.theirPart) response += `Their part: ${p.theirPart}\n`;
  if (p.yourPart) response += `Your part: ${p.yourPart}\n`;
  if (p.whatTheyWant) response += `What repair looks like: ${p.whatTheyWant}\n`;
  response += `\n---\n\n**Repair truths:**\n\n`;
  response += `- Repair attempts matter more than perfect words\n`;
  response += `- The goal is understanding, not winning\n`;
  response += `- You can only own your part - you can't make them own theirs\n`;
  response += `- Repair is a process, not a single conversation\n`;
  response += `- Some ruptures reveal incompatibilities - that's information\n\n---\n\n`;
  response += `**The Repair Conversation:**\n\n`;
  response += `**1. Lead with intention**\n"I want to repair this. Our relationship matters to me."\n\n`;
  response += `**2. Own your part first**\n"What I contributed to this was [your part]." (Don't wait for them to own theirs first)\n\n`;
  response += `**3. Share your experience (not blame)**\n"When [X happened], I felt [emotion]." (Not "You made me feel [emotion]")\n\n`;
  response += `**4. Seek to understand**\n"Help me understand your experience. What was it like for you?"\n\n`;
  response += `**5. Define what you need**\n"For me to move forward, I need [need]." (Be specific)\n\n`;
  response += `**6. Ask what they need**\n"What do you need from me?"\n\n---\n\n`;
  response += `**If it goes sideways:**\n`;
  response += `- "I can see we're both upset. Can we pause and come back to this?"\n`;
  response += `- "I'm trying to repair, not attack. Can we try again?"\n`;
  response += `- "I hear that you're hurt too. I want to understand."\n\n`;
  response += `What feels like the hardest part of this for you?`;
  return response;
}

function buildRepairRelationshipRupture(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'repairRelationshipRupture',
    name: 'Repair Relationship Rupture',
    description: 'Address and repair a rupture in a relationship',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'repair', 'rupture', 'relationships'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('repairRelationshipRupture'),
        parameters: z.object({
          whatHappened: z.string().describe('What caused the rupture'),
          relationship: z.string().describe('The relationship affected'),
          theirPart: z.string().optional().describe('What the other person did'),
          yourPart: z.string().optional().describe('What their own part might be'),
          whatTheyWant: z.string().optional().describe('What repair would look like'),
        }),
        execute: async (params, { ctx: toolCtx }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Preparing relationship repair');
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'difficult-conversations',
            type: 'decision',
            summary: `Preparing to repair relationship rupture: ${params.relationship}`,
            emotionalWeight: 'heavy',
            topics: ['relationships', 'repair', 'difficult-conversations'],
          });
          await Promise.resolve();
          return formatRepairRupture(params);
        },
      }),
  };
}

function formatMakeAmends(whatYouDid: string, whoWasHurt: string, impact?: string): string {
  let response = `**Making Amends**\n\nWhat you did: ${whatYouDid}\nWho was affected: ${whoWasHurt}\n`;
  if (impact) response += `Impact: ${impact}\n`;
  response += `\n---\n\n**Amends vs. Apology:**\n\n`;
  response += `- **Apology:** "I'm sorry I did that."\n`;
  response += `- **Amends:** "I'm sorry, here's how I'll make it right, and here's how I'll be different."\n\n`;
  response += `Amends require action, not just words.\n\n---\n\n`;
  response += `**The Amends Formula:**\n\n`;
  response += `**1. Name what you did specifically**\n`;
  response += `Not "I'm sorry if I hurt you" → "I'm sorry I [specific action]."\n_Your version:_ "I'm sorry I _______"\n\n`;
  response += `**2. Acknowledge the impact**\n`;
  response += `"I understand that caused you to feel [impact]" / "That resulted in [impact]"\n_Your version:_ "I understand that _______"\n\n`;
  response += `**3. Take responsibility without excuses**\n`;
  response += `Not "I'm sorry, BUT [excuse]" → "I take full responsibility."\n_Your version:_ "There's no excuse. I _______"\n\n`;
  response += `**4. State how you'll make it right**\n`;
  response += `What action can you take to repair the damage?\n_Your version:_ "I want to make it right by _______"\n\n`;
  response += `**5. Commit to different behavior**\n`;
  response += `"Going forward, I commit to [change]"\n_Your version:_ "In the future, I will _______"\n\n`;
  response += `**6. Ask what they need**\n"Is there anything else you need from me?"\n\n---\n\n`;
  response += `**Important notes:**\n`;
  response += `- You're not entitled to forgiveness. That's their choice.\n`;
  response += `- The amends are for them, not to make yourself feel better.\n`;
  response += `- Actions over time matter more than words.\n`;
  response += `- Sometimes the best amends is changed behavior.\n\n`;
  response += `Does this feel like something you're ready to do?`;
  return response;
}

function buildMakeAmends(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'makeAmends',
    name: 'Make Amends',
    description: 'Prepare to make amends for something you did',
    domain: 'difficult-conversations',
    additionalDomains: ['second-chances', 'grief', 'meaning', 'connection'],
    tags: ['difficult-conversations', 'amends', 'apology', 'accountability'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('makeAmends'),
        parameters: z.object({
          whatYouDid: z.string().describe('What they did that needs amending'),
          whoWasHurt: z.string().describe('Who was affected'),
          impact: z.string().optional().describe('The impact on the other person'),
        }),
        execute: async ({ whatYouDid, whoWasHurt, impact }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Preparing to make amends');
          await Promise.resolve();
          return formatMakeAmends(whatYouDid, whoWasHurt, impact);
        },
      }),
  };
}

export function createRepairTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [buildRepairRelationshipRupture(tool), buildMakeAmends(tool)];
}
