/**
 * Life Transitions — Grief & Emotional Processing Tools.
 *
 * @module tools/domains/life-transitions/processing-tools
 */

import { z } from 'zod';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistKeyMoment, type ToolCtxWithUserData } from '../shared/persistence.js';
import type { LivekitToolFactory } from './index.js';
import { DUAL_EMOTIONS_WISDOM, TRANSITION_TYPES } from './transitions-data.js';

function formatGrieveWhatWas(whatYoureLosing: string, isHappyTransition?: boolean): string {
  let response = '';
  if (isHappyTransition) {
    response += `**You're allowed to grieve this, even when the transition is "happy"**\n\n`;
    response += `We don't talk enough about the grief inside good things. A wedding means grieving single life. A baby means grieving freedom. A promotion means grieving a simpler role.\n\n`;
    response += `Acknowledging what you're losing doesn't mean you're not grateful. It means you're human.\n\n`;
  } else {
    response += `**What you're losing matters**\n\n`;
    response += `${whatYoureLosing}. I want to just sit with that for a moment.\n\n`;
  }
  response += `**Let me ask you:**\n`;
  response += `What did ${whatYoureLosing} give you?\n`;
  response += `What will you miss most?\n`;
  response += `What do you wish you could say to it, or about it, before you let it go?\n\n`;
  const relevantWisdom = TRANSITION_TYPES.loss_transition.wisdom[Math.floor(Math.random() * 4)];
  response += `*"${relevantWisdom}"*\n\n`;
  response += `Take your time with this. There's no rush to be "okay."`;
  return response;
}

function buildGrieveWhatWas(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'grieveWhatWas',
    name: 'Grieve What Was',
    description: 'Honor the grief that comes with transition, even "happy" ones',
    domain: 'life-transitions',
    additionalDomains: ['grief', 'second-chances', 'meaning'],
    tags: ['life-transitions', 'grief', 'processing', 'loss'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('grieveWhatWas'),
        parameters: z.object({
          whatYoureLosing: z
            .string()
            .describe("What they're losing or have lost in this transition"),
          theTransition: z.string().optional().describe('What transition is causing this loss'),
          isHappyTransition: z
            .boolean()
            .optional()
            .describe('Is this a "happy" transition like wedding, baby, promotion?'),
        }),
        execute: async ({ whatYoureLosing, isHappyTransition }, { ctx: toolCtx }) => {
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'life-transitions',
            type: 'shared_vulnerability',
            summary: `User processing grief about losing: ${whatYoureLosing}`,
            emotionalWeight: 'heavy',
            topics: ['grief', 'transition', 'loss'],
          });
          await Promise.resolve();
          return formatGrieveWhatWas(whatYoureLosing, isHappyTransition);
        },
      }),
  };
}

function formatHoldDualEmotions(emotion1: string, emotion2: string, situation?: string): string {
  const matchingPair = DUAL_EMOTIONS_WISDOM.find(
    (w) =>
      w.pair.toLowerCase().includes(emotion1.toLowerCase()) ||
      w.pair.toLowerCase().includes(emotion2.toLowerCase())
  );

  let response = `**You can feel ${emotion1} AND ${emotion2}. Both are true.**\n\n`;
  if (matchingPair) {
    response += `This combination is so common: ${matchingPair.example}\n\n`;
    response += `*"${matchingPair.wisdom}"*\n\n`;
  }
  response += `Our culture tells us emotions should be simple. Pick one. Decide how you feel.\n\n`;
  response += `But life is more complex than that. The heart is big enough to hold contradictions.\n\n`;
  if (situation) {
    response += `In ${situation}, of COURSE you feel both ${emotion1} and ${emotion2}. `;
    response += `That's not confusion - that's depth.\n\n`;
  }
  response += `**What would it be like to:**\n`;
  response += `• Give yourself permission to feel ${emotion1} fully, without guilt\n`;
  response += `• AND give yourself permission to feel ${emotion2} fully, without shame\n`;
  response += `• Let them both be true at the same time?\n\n`;
  response += `You don't have to resolve the contradiction. You just have to hold it with compassion.`;
  return response;
}

function buildHoldDualEmotions(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'holdDualEmotions',
    name: 'Hold Dual Emotions',
    description: 'Help user hold two seemingly contradictory emotions at once',
    domain: 'life-transitions',
    tags: ['life-transitions', 'emotions', 'complexity', 'both-and'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('holdDualEmotions'),
        parameters: z.object({
          emotion1: z.string().describe("First emotion they're feeling"),
          emotion2: z.string().describe('Second, seemingly conflicting emotion'),
          situation: z.string().optional().describe('What situation is triggering these feelings'),
        }),
        execute: async ({ emotion1, emotion2, situation }) => {
          await Promise.resolve();
          return formatHoldDualEmotions(emotion1, emotion2, situation);
        },
      }),
  };
}

function formatAmbiguousLoss(typeOfLoss: string, whatMakesItHard?: string): string {
  let response = `**Ambiguous loss is one of the hardest kinds of grief**\n\n`;
  response += `${typeOfLoss}. There's no funeral. No clear ending. No closure that society recognizes.\n\n`;
  if (whatMakesItHard) {
    response += `What makes it particularly hard: ${whatMakesItHard}. I hear you.\n\n`;
  }
  response += `**With ambiguous loss:**\n`;
  response += `• The person might be physically present but psychologically absent\n`;
  response += `• Or physically absent but still psychologically present\n`;
  response += `• The loss keeps happening, over and over\n`;
  response += `• People don't know how to support you because "no one died"\n`;
  response += `• You might feel guilty for grieving someone still alive\n\n`;
  response += `**What might help:**\n`;
  response += `• Acknowledge that this IS grief, even without death\n`;
  response += `• Create your own rituals for honoring what you've lost\n`;
  response += `• Find others who understand this specific kind of pain\n`;
  response += `• Let yourself grieve in waves - it's not linear\n`;
  response += `• Hold hope AND accept reality - both can be true\n\n`;
  response += `You're grieving something real, even if others can't see it. Your loss is valid.`;
  return response;
}

function buildNavigateAmbiguousLoss(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'navigateAmbiguousLoss',
    name: 'Navigate Ambiguous Loss',
    description: 'Support for losses that lack clear endings or closure',
    domain: 'life-transitions',
    tags: ['life-transitions', 'ambiguous-loss', 'grief', 'no-closure'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('navigateAmbiguousLoss'),
        parameters: z.object({
          typeOfLoss: z.string().describe("What kind of ambiguous loss they're experiencing"),
          whatMakesItHard: z
            .string()
            .optional()
            .describe('What makes this particular loss so difficult'),
        }),
        execute: async ({ typeOfLoss, whatMakesItHard }, { ctx: toolCtx }) => {
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'life-transitions',
            type: 'concern',
            summary: `User processing ambiguous loss: ${typeOfLoss}`,
            emotionalWeight: 'heavy',
            topics: ['ambiguous-loss', 'grief', 'no-closure'],
          });
          await Promise.resolve();
          return formatAmbiguousLoss(typeOfLoss, whatMakesItHard);
        },
      }),
  };
}

export function createProcessingTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [buildGrieveWhatWas(tool), buildHoldDualEmotions(tool), buildNavigateAmbiguousLoss(tool)];
}
