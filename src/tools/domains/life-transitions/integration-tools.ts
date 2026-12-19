/**
 * Life Transitions — Ritual, Preservation & Adaptation Tools.
 *
 * @module tools/domains/life-transitions/integration-tools
 */

import { z } from 'zod';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistKeyMoment, type ToolCtxWithUserData } from '../shared/persistence.js';
import type { LivekitToolFactory } from './index.js';
import { TRANSITION_RITUALS, TRANSITION_STAGES } from './transitions-data.js';

function formatCreateRitual(
  ritualType: 'ending' | 'beginning' | 'neutral_zone',
  theTransition: string,
  elements?: string
): string {
  const rituals =
    TRANSITION_RITUALS[
      ritualType === 'ending'
        ? 'endings'
        : ritualType === 'beginning'
          ? 'beginnings'
          : 'neutral_zone'
    ];
  const label =
    ritualType === 'ending' ? 'Closing' : ritualType === 'beginning' ? 'Beginning' : 'Holding';

  let response = `**Creating a ${label} Ritual for ${theTransition}**\n\n`;
  response += `Rituals help us mark what matters. They take internal experiences and give them external form.\n\n`;
  response += `**Ritual Ideas:**\n\n`;
  rituals.forEach((r) => {
    response += `**${r.name}**\n${r.description}\n\n`;
  });
  if (elements) {
    response += `---\n\nYou mentioned wanting to include: ${elements}\n\nThat could be woven into any of these. What feels right?\n\n`;
  }
  response += `**Things that make rituals powerful:**\n`;
  response += `• Involve the body (movement, touch, physical objects)\n`;
  response += `• Include witnesses when possible\n`;
  response += `• Have a clear beginning, middle, and end\n`;
  response += `• Connect to your specific story and meaning\n`;
  response += `• Can be repeated or referenced later\n\n`;
  response += `Which of these resonates? Or would you like to design something custom?`;
  return response;
}

function buildCreateTransitionRitual(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'createTransitionRitual',
    name: 'Create Transition Ritual',
    description: 'Design a ritual to mark the transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'ritual', 'ceremony', 'marking'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('createTransitionRitual'),
        parameters: z.object({
          ritualType: z
            .enum(['ending', 'beginning', 'neutral_zone'])
            .describe('What phase of transition to mark'),
          theTransition: z.string().describe("What transition they're going through"),
          elements: z.string().optional().describe('Any specific elements they want included'),
        }),
        execute: async ({ ritualType, theTransition, elements }) => {
          await Promise.resolve();
          return formatCreateRitual(ritualType, theTransition, elements);
        },
      }),
  };
}

function formatPreserveWhatMatters(whatMatters?: string): string {
  let response = `**What Matters Enough to Carry Forward**\n\n`;
  response += `Transition doesn't mean losing everything. Some things deserve to come with you.\n\n`;
  if (whatMatters) {
    response += `You've named: ${whatMatters}\n\nThat clarity is valuable. Let's deepen it.\n\n`;
  }
  response += `**Areas to consider:**\n\n`;
  response += `**Values** - What principles guide you? Which ones become MORE important in this transition?\n\n`;
  response += `**Relationships** - Who do you want to intentionally maintain through this change? Who needs to know they still matter to you?\n\n`;
  response += `**Practices** - What daily/weekly practices anchor you? Which ones serve who you're becoming?\n\n`;
  response += `**Memories** - What moments from the past chapter do you want to actively remember? How will you honor them?\n\n`;
  response += `**Parts of Yourself** - What qualities about yourself do you want to protect through this change?\n\n---\n\n`;
  response += `Not everything from the past needs to come forward. But the things that matter deserve intention.`;
  return response;
}

function buildPreserveWhatMatters(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'preserveWhatMatters',
    name: 'Preserve What Matters',
    description: 'Identify what to carry forward through the transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'values', 'preservation', 'intentional'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('preserveWhatMatters'),
        parameters: z.object({
          theTransition: z.string().describe("What transition they're going through"),
          whatMatters: z.string().optional().describe("What they've identified as mattering"),
        }),
        execute: async ({ theTransition, whatMatters }, { ctx: toolCtx }) => {
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'life-transitions',
            type: 'decision',
            summary: `User identifying what to preserve through: ${theTransition}`,
            emotionalWeight: 'medium',
            topics: ['values', 'preservation', 'intentional-transition'],
          });
          await Promise.resolve();
          return formatPreserveWhatMatters(whatMatters);
        },
      }),
  };
}

function formatEmbraceUncertainty(whatFeelsUncertain: string, howTheyreCoping?: string): string {
  let response = `**The Uncertainty of ${whatFeelsUncertain}**\n\n`;
  response += `Uncertainty is hard. Our brains crave closure, prediction, control.\n\n`;
  if (howTheyreCoping) {
    response += `You mentioned you're coping by: ${howTheyreCoping}\nThat's a survival strategy. It makes sense.\n\n`;
  }
  response += `**Things that help with uncertainty:**\n\n`;
  response += `**1. Distinguish what you CAN control from what you can't**\nFocus energy on the can-control list. Release the rest.\n\n`;
  response += `**2. Shrink your time horizon**\nInstead of "What will my life be?", try "What do I need today?"\n\n`;
  response += `**3. Name your worst-case scenario**\nOften the fear of the unknown is worse than the known-fear. Name it.\n\n`;
  response += `**4. Find one fixed point**\nWhat's true no matter what happens? One thing you know for sure?\n\n`;
  response += `**5. Practice "And I'll handle it"**\n"I don't know what will happen, AND I'll handle it."\n\n---\n\n`;
  response += `*"${TRANSITION_STAGES.neutral_zone.guidance}"*\n\n`;
  response += `What do you KNOW is true, even in all this uncertainty?`;
  return response;
}

function buildEmbraceUncertainty(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'embraceUncertainty',
    name: 'Embrace Uncertainty',
    description: 'Support for sitting with not-knowing during transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'uncertainty', 'unknown', 'patience'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('embraceUncertainty'),
        parameters: z.object({
          whatFeelsUncertain: z.string().describe('What feels most uncertain'),
          howTheyreCoping: z
            .string()
            .optional()
            .describe("How they're currently coping with uncertainty"),
        }),
        execute: async ({ whatFeelsUncertain, howTheyreCoping }) => {
          await Promise.resolve();
          return formatEmbraceUncertainty(whatFeelsUncertain, howTheyreCoping);
        },
      }),
  };
}

function formatAdaptToNewNormal(
  whatChanged: string,
  whatStruggling?: string,
  howLongSince?: string
): string {
  let response = `**Adapting to Life After ${whatChanged}**\n\n`;
  if (howLongSince) {
    response += `It's been ${howLongSince}. Every adaptation has its own timeline.\n\n`;
  }
  if (whatStruggling) {
    response += `You're finding ${whatStruggling} particularly hard. That's important to know.\n\n`;
  }
  response += `**Adaptation often requires:**\n\n`;
  response += `**New Routines**\nWhat daily/weekly rhythms need to change? What new anchors can you create?\n\n`;
  response += `**New Language**\nHow do you introduce yourself now? What story do you tell about your life?\n\n`;
  response += `**New Environments**\nDo you need different spaces, people, or contexts that fit who you're becoming?\n\n`;
  response += `**New Expectations**\nWhat can you reasonably expect from yourself right now? What's too much too soon?\n\n`;
  response += `**Permission Slips**\nWhat do you need permission to do (or not do) while you're adapting?\n\n---\n\n`;
  response += `Adaptation isn't linear. You might feel like you've "got it" one day and lost it the next. That's normal.\n\n`;
  response += `What's one small thing you could change this week that would help you adapt?`;
  return response;
}

function buildAdaptToNewNormal(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'adaptToNewNormal',
    name: 'Adapt to New Normal',
    description: 'Practical support for adjusting to life after transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'adaptation', 'new-normal', 'practical'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('adaptToNewNormal'),
        parameters: z.object({
          whatChanged: z.string().describe('What major thing changed'),
          whatStruggling: z.string().optional().describe('What specific adjustments are hardest'),
          howLongSince: z.string().optional().describe('How long since the change'),
        }),
        execute: async ({ whatChanged, whatStruggling, howLongSince }) => {
          await Promise.resolve();
          return formatAdaptToNewNormal(whatChanged, whatStruggling, howLongSince);
        },
      }),
  };
}

export function createIntegrationTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [
    buildCreateTransitionRitual(tool),
    buildPreserveWhatMatters(tool),
    buildEmbraceUncertainty(tool),
    buildAdaptToNewNormal(tool),
  ];
}
