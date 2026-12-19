/**
 * Life Transitions — Identity & Meaning Exploration Tools.
 *
 * @module tools/domains/life-transitions/identity-meaning-tools
 */

import { z } from 'zod';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistKeyMoment, type ToolCtxWithUserData } from '../shared/persistence.js';
import type { LivekitToolFactory } from './index.js';
import { IDENTITY_QUESTIONS, TRANSITION_TYPES } from './transitions-data.js';

function formatIdentityShift(
  focus: 'past' | 'present' | 'future',
  specificQuestion?: string
): string {
  const questionKey =
    focus === 'past'
      ? 'honoring_past'
      : focus === 'present'
        ? 'exploring_present'
        : 'discovering_future';
  const questions = [...IDENTITY_QUESTIONS[questionKey]];

  let response = '';
  if (focus === 'past') {
    response += `**Honoring Who You Were**\n\nYour past self got you here. Before letting go, let's appreciate them.\n\n`;
  } else if (focus === 'present') {
    response += `**Exploring Who You Are Now**\n\nThe in-between can feel disorienting. Let's ground in what's true right now.\n\n`;
  } else {
    response += `**Discovering Who You're Becoming**\n\nYour future self is emerging. Let's catch glimpses of them.\n\n`;
  }

  if (specificQuestion) {
    response += `You asked: "${specificQuestion}"\n\nThat's such an important question. Let me offer some related ones to sit with:\n\n`;
  } else {
    response += `**Questions to sit with:**\n\n`;
  }

  const selectedQuestions = questions.sort(() => 0.5 - Math.random()).slice(0, 3);
  selectedQuestions.forEach((q, i) => {
    response += `${i + 1}. ${q}\n\n`;
  });
  response += `---\n\nThere's no right answer. Just notice what comes up. What's stirring in you?`;
  return response;
}

function buildExploreIdentityShift(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'exploreIdentityShift',
    name: 'Explore Identity Shift',
    description: 'Explore how identity is changing through transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'identity', 'exploration', 'who-am-i'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('exploreIdentityShift'),
        parameters: z.object({
          focus: z
            .enum(['past', 'present', 'future'])
            .describe('Which aspect of identity to explore'),
          specificQuestion: z
            .string()
            .optional()
            .describe("Any specific identity question they're wrestling with"),
        }),
        execute: async ({ focus, specificQuestion }) => {
          await Promise.resolve();
          return formatIdentityShift(focus, specificQuestion);
        },
      }),
  };
}

function formatWhoAmIBecoming(
  glimpsesTheyveNoticed?: string,
  whatTheyHope?: string,
  whatTheyFear?: string
): string {
  let response = `**The You That's Emerging**\n\n`;
  if (glimpsesTheyveNoticed) {
    response += `You've noticed: ${glimpsesTheyveNoticed}\n\n`;
    response += `Those glimpses matter. They're breadcrumbs showing you who you're becoming.\n\n`;
  }
  if (whatTheyHope && whatTheyFear) {
    response += `You hope: ${whatTheyHope}\nYou fear: ${whatTheyFear}\n\n`;
    response += `Both the hope and the fear point to what matters to you. They're both information.\n\n`;
  } else if (whatTheyHope) {
    response += `Your hope - ${whatTheyHope} - is a compass. Follow it.\n\n`;
  } else if (whatTheyFear) {
    response += `Your fear - ${whatTheyFear} - is also telling you something important about what you care about.\n\n`;
  }
  const { wisdom } = TRANSITION_TYPES.identity_shift;
  response += `**Something I believe about becoming:**\n\n*"${wisdom[Math.floor(Math.random() * wisdom.length)]}"*\n\n`;
  response += `**Questions for your emerging self:**\n`;
  response += `• What does this new version of you need to thrive?\n`;
  response += `• What would they do differently than the old you?\n`;
  response += `• What message do they have for you right now?\n\n`;
  response += `The person you're becoming already exists inside you. You're not creating them - you're revealing them.`;
  return response;
}

function buildWhoAmIBecoming(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'whoAmIBecoming',
    name: 'Who Am I Becoming',
    description: 'Explore the emerging new identity through transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'identity', 'future-self', 'becoming'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('whoAmIBecoming'),
        parameters: z.object({
          glimpsesTheyveNoticed: z
            .string()
            .optional()
            .describe("Any glimpses they've noticed of their new self"),
          whatTheyHope: z.string().optional().describe("What they hope about who they're becoming"),
          whatTheyFear: z.string().optional().describe("What they fear about who they're becoming"),
        }),
        execute: async (
          { glimpsesTheyveNoticed, whatTheyHope, whatTheyFear },
          { ctx: toolCtx }
        ) => {
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'life-transitions',
            type: 'breakthrough',
            summary: "User exploring who they're becoming in transition",
            emotionalWeight: 'medium',
            topics: ['identity', 'future-self', 'becoming'],
          });
          await Promise.resolve();
          return formatWhoAmIBecoming(glimpsesTheyveNoticed, whatTheyHope, whatTheyFear);
        },
      }),
  };
}

function formatHonorWhoYouWere(pastIdentity: string, whatItGaveThem?: string): string {
  let response = `**Honoring ${pastIdentity}**\n\nBefore we let something go, it deserves to be honored.\n\n`;
  if (whatItGaveThem) {
    response += `That version of you - they gave you: ${whatItGaveThem}\n\n`;
    response += `That's not nothing. That person got you here. They did their best with what they knew.\n\n`;
  }
  response += `**If you could write a letter to that version of yourself, what would you say?**\n\n`;
  response += `Some things you might include:\n`;
  response += `• "Thank you for [gift]" (what they did for you)\n`;
  response += `• "I forgive you for [imperfection]" (where they fell short)\n`;
  response += `• "I'm keeping [strength]" (what you'll carry forward)\n`;
  response += `• "I'm releasing [habit]" (what no longer serves)\n`;
  response += `• "You did well because [effort]" (acknowledging their effort)\n\n---\n\n`;
  response += `*"Your old identity served you. Thank it and let it evolve."*\n\n`;
  response += `What would you want to say to that version of yourself?`;
  return response;
}

function buildHonorWhoYouWere(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'honorWhoYouWere',
    name: 'Honor Who You Were',
    description: 'Appreciate and thank the past version of self',
    domain: 'life-transitions',
    tags: ['life-transitions', 'identity', 'past-self', 'gratitude'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('honorWhoYouWere'),
        parameters: z.object({
          pastIdentity: z
            .string()
            .describe("The identity or version of self they're leaving behind"),
          whatItGaveThem: z.string().optional().describe('What that identity gave them'),
        }),
        execute: async ({ pastIdentity, whatItGaveThem }) => {
          await Promise.resolve();
          return formatHonorWhoYouWere(pastIdentity, whatItGaveThem);
        },
      }),
  };
}

function formatFindMeaning(theTransition: string, whatFeelsMeaningless?: string): string {
  let response = `**Finding Meaning in ${theTransition}**\n\n`;
  if (whatFeelsMeaningless) {
    response += `You're right to name what feels meaningless: ${whatFeelsMeaningless}\n\n`;
    response += `Sometimes naming the void is the first step to finding light in it.\n\n`;
  }
  response += `Meaning doesn't always arrive fully formed. Sometimes it emerges slowly, in pieces.\n\n`;
  response += `**Questions that might help meaning surface:**\n\n`;
  response += `1. **What is this transition teaching you?**\n   About yourself, about life, about what matters?\n\n`;
  response += `2. **How might this experience help you help others someday?**\n   Your struggle could become your gift.\n\n`;
  response += `3. **What values is this transition clarifying?**\n   Sometimes we don't know what we believe until we're tested.\n\n`;
  response += `4. **If you trusted that this is happening FOR you (not just TO you), what might the purpose be?**\n   This isn't about toxic positivity - it's about agency.\n\n---\n\n`;
  response += `*You don't have to find meaning right now. Sometimes meaning finds us when we're ready.*`;
  return response;
}

function buildFindMeaningInTransition(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'findMeaningInTransition',
    name: 'Find Meaning in Transition',
    description: 'Explore what meaning or purpose can be found in this transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'meaning', 'purpose', 'wisdom'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('findMeaningInTransition'),
        parameters: z.object({
          theTransition: z.string().describe("What transition they're going through"),
          whatFeelsMeaningless: z
            .string()
            .optional()
            .describe('What aspects feel meaningless or purposeless'),
        }),
        execute: async ({ theTransition, whatFeelsMeaningless }, { ctx: toolCtx }) => {
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'life-transitions',
            type: 'breakthrough',
            summary: `User seeking meaning in transition: ${theTransition}`,
            emotionalWeight: 'medium',
            topics: ['meaning', 'purpose', 'transition'],
          });
          await Promise.resolve();
          return formatFindMeaning(theTransition, whatFeelsMeaningless);
        },
      }),
  };
}

export function createIdentityAndMeaningTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [
    buildExploreIdentityShift(tool),
    buildWhoAmIBecoming(tool),
    buildHonorWhoYouWere(tool),
    buildFindMeaningInTransition(tool),
  ];
}
