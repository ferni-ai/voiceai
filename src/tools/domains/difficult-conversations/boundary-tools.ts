/**
 * Difficult Conversations — Boundary & Graceful Decline Tools.
 *
 * @module tools/domains/difficult-conversations/boundary-tools
 */

import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import type { LivekitToolFactory } from './index.js';

function formatBoundaryResponse(
  boundary: string,
  withWhom: string,
  whatHappensNow?: string,
  pastAttempts?: string
): string {
  let response = `**Setting a Boundary**\n\nBoundary: ${boundary}\nWith: ${withWhom}\n`;
  if (whatHappensNow) response += `Current pattern: ${whatHappensNow}\n`;
  if (pastAttempts) response += `Past attempts: ${pastAttempts}\n`;
  response += `\n---\n\n**Boundary Truths:**\n\n`;
  response += `- Boundaries are about YOUR behavior, not controlling others\n`;
  response += `- "No" is a complete sentence (but explanation can help)\n`;
  response += `- You can be kind AND firm\n`;
  response += `- Their reaction is not your responsibility\n`;
  response += `- Boundaries without consequences are just requests\n\n---\n\n`;
  response += `**The Boundary Formula:**\n\n`;
  response += `**1. State the boundary clearly**\n`;
  response += `"I'm not available for [limit]" / "I won't be [action]" / "I need [need]"\n`;
  response += `_Your version:_ "I _______"\n\n`;
  response += `**2. Brief explanation (optional)**\n`;
  response += `"Because [reason]" (Keep it short - you don't have to justify)\n`;
  response += `_Your version:_ "Because _______"\n\n`;
  response += `**3. State the consequence**\n`;
  response += `"If [boundary is crossed], I will [consequence]"\n`;
  response += `Note: The consequence is about what YOU will do, not punishing them.\n`;
  response += `_Your version:_ "If _______, I will _______"\n\n`;
  response += `**4. Express care (if true)**\n`;
  response += `"This isn't about not caring about you. It's about taking care of myself."\n\n---\n\n`;
  response += `**Common pushback and responses:**\n\n`;
  response += `**"You're being selfish"**\n→ "Taking care of myself isn't selfish. It's necessary."\n\n`;
  response += `**"You never had this boundary before"**\n→ "I'm setting it now. People are allowed to grow."\n\n`;
  response += `**"You're overreacting"**\n→ "This is what I need. I'm not asking you to understand it."\n\n`;
  response += `Would you like to practice saying this boundary out loud?`;
  return response;
}

function buildSetBoundaryConversation(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'setBoundaryConversation',
    name: 'Set Boundary Conversation',
    description: 'Prepare to set or enforce a boundary',
    domain: 'difficult-conversations',
    additionalDomains: ['connection', 'relationships', 'second-chances'],
    tags: ['difficult-conversations', 'boundaries', 'limits', 'assertiveness'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('setBoundaryConversation'),
        parameters: z.object({
          boundary: z.string().describe('The boundary they need to set'),
          withWhom: z.string().describe('Who they need to set it with'),
          whatHappensNow: z
            .string()
            .optional()
            .describe('What currently happens that crosses the boundary'),
          pastAttempts: z.string().optional().describe('Past attempts to set this boundary'),
        }),
        execute: async ({ boundary, withWhom, whatHappensNow, pastAttempts }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Preparing boundary conversation');
          await Promise.resolve();
          return formatBoundaryResponse(boundary, withWhom, whatHappensNow, pastAttempts);
        },
      }),
  };
}

function formatSayNoWithGrace(
  whatToDecline: string,
  whyItsHard?: string,
  relationship?: string
): string {
  let response = `**Saying No With Grace**\n\nYou need to decline: ${whatToDecline}\n`;
  if (relationship) response += `Relationship: ${relationship}\n`;
  if (whyItsHard) response += `Why it's hard: ${whyItsHard}\n`;
  response += `\n---\n\n**The truth about "no":**\n\n`;
  response += `- Every "yes" to something is a "no" to something else\n`;
  response += `- Saying yes when you mean no breeds resentment\n`;
  response += `- People respect clear no's more than reluctant yes's\n`;
  response += `- You don't owe anyone an explanation\n`;
  response += `- "No" protects your yes's\n\n---\n\n`;
  response += `**Ways to say no:**\n\n`;
  response += `**The Direct No:**\n"No, I can't do that." / "That doesn't work for me."\n\n`;
  response += `**The Gracious No:**\n"Thank you for thinking of me. I'm not able to."\n\n`;
  response += `**The Raincheck No:**\n"I can't right now. Let's revisit another time."\n\n`;
  response += `**The Partial No:**\n"I can't do X, but I could do Y."\n\n`;
  response += `**The Honest No:**\n"I don't have capacity for that right now."\n\n`;
  response += `**The Priority No:**\n"I have other commitments I need to honor."\n\n---\n\n`;
  response += `**What you DON'T need to do:**\n`;
  response += `- Over-explain or justify\n- Apologize excessively\n- Lie or make excuses\n`;
  response += `- Feel guilty (easier said than done, I know)\n- Say yes and then resent it\n\n`;
  response += `Which approach fits your situation? Would you like to practice?`;
  return response;
}

function buildSayNoWithGrace(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'practiceDecline',
    name: 'Practice Declining',
    description: 'Practice saying no in difficult conversations without guilt',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'no', 'decline', 'grace'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('sayNoWithGrace'),
        parameters: z.object({
          whatToDecline: z.string().describe('What they need to say no to'),
          whyItsHard: z.string().optional().describe('Why saying no feels hard'),
          relationship: z.string().optional().describe('Their relationship to the person'),
        }),
        execute: async ({ whatToDecline, whyItsHard, relationship }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Helping say no with grace');
          await Promise.resolve();
          return formatSayNoWithGrace(whatToDecline, whyItsHard, relationship);
        },
      }),
  };
}

export function createBoundaryTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [buildSetBoundaryConversation(tool), buildSayNoWithGrace(tool)];
}
