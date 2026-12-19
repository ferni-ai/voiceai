/**
 * Life Transitions — Recognition & Stage Identification Tools.
 *
 * @module tools/domains/life-transitions/recognition-tools
 */

import { z } from 'zod';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistKeyMoment, type ToolCtxWithUserData } from '../shared/persistence.js';
import type { LivekitToolFactory } from './index.js';
import { TRANSITION_STAGES, TRANSITION_TYPES } from './transitions-data.js';

const TRANSITION_TYPE_PATTERNS: ReadonlyArray<
  readonly [keyof typeof TRANSITION_TYPES, readonly string[]]
> = [
  ['loss_transition', ['death', 'died', 'divorce', 'lost', 'laid off', 'diagnosis']],
  ['unwanted_transition', ["didn't want", 'forced', 'unexpected', 'betrayal', 'aging parent']],
  [
    'beginning_transition',
    ['new baby', 'married', 'getting married', 'new job', 'moving to', 'starting'],
  ],
  [
    'growth_transition',
    ['empty nest', 'turning 40', 'turning 50', 'birthday', 'midlife', 'growing up'],
  ],
];

function identifyTransitionType(description: string): keyof typeof TRANSITION_TYPES {
  const lower = description.toLowerCase();
  for (const [kind, keywords] of TRANSITION_TYPE_PATTERNS) {
    if (keywords.some((kw) => lower.includes(kw))) {
      return kind;
    }
  }
  return 'identity_shift';
}

function identifyTransitionStage(experiencing: string): keyof typeof TRANSITION_STAGES {
  const lower = experiencing.toLowerCase();
  if (
    lower.includes('denial') ||
    lower.includes("can't believe") ||
    lower.includes('anger') ||
    lower.includes('grieving') ||
    lower.includes('loss') ||
    lower.includes('letting go')
  ) {
    return 'ending';
  }
  if (
    lower.includes('energy') ||
    lower.includes('excited') ||
    lower.includes('hope') ||
    lower.includes('new sense') ||
    lower.includes('clarity') ||
    lower.includes('ready')
  ) {
    return 'new_beginning';
  }
  return 'neutral_zone';
}

function formatAcknowledgeTransition(
  transitionDescription: string,
  howLong?: string,
  howTheyreFeeling?: string
): { response: string; transitionType: keyof typeof TRANSITION_TYPES } {
  const transitionType = identifyTransitionType(transitionDescription);
  const typeInfo = TRANSITION_TYPES[transitionType];

  let response = `**I hear you. ${transitionDescription}**\n\n`;
  response += `This is significant. ${typeInfo.name} changes touch everything - who you are, how you move through the world, what feels familiar.\n\n`;
  if (howLong) {
    response += `You've been in this for ${howLong}. That's real time spent navigating something hard.\n\n`;
  }
  if (howTheyreFeeling) {
    response += `And you're feeling ${howTheyreFeeling}. That makes complete sense. `;
    response += `Many people in ${typeInfo.name.toLowerCase()}s feel: ${typeInfo.common_feelings.join(', ')}. `;
    response += `Whatever you're feeling - it's valid.\n\n`;
  }
  response += `**The core question of this kind of transition is:**\n`;
  response += `*"${typeInfo.core_question}"*\n\n`;
  response += `There's no rush to answer that. But I want you to know - I see the weight of what you're carrying.\n\n`;
  response += `Would you like to explore what stage of this transition you're in, or just talk about how you're doing?`;
  return { response, transitionType };
}

function buildAcknowledgeTransition(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'acknowledgeTransition',
    name: 'Acknowledge Transition',
    description: 'Acknowledge and validate the magnitude of a life transition',
    domain: 'life-transitions',
    tags: ['life-transitions', 'validation', 'recognition', 'support'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('acknowledgeTransition'),
        parameters: z.object({
          transitionDescription: z.string().describe("What transition they're going through"),
          howLong: z.string().optional().describe("How long they've been in this transition"),
          howTheyreFeeling: z.string().optional().describe("How they're feeling about it"),
        }),
        execute: async ({ transitionDescription, howLong, howTheyreFeeling }, { ctx: toolCtx }) => {
          const { response, transitionType } = formatAcknowledgeTransition(
            transitionDescription,
            howLong,
            howTheyreFeeling
          );
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'life-transitions',
            type: 'milestone',
            summary: `User acknowledged life transition: ${transitionDescription}`,
            emotionalWeight: 'heavy',
            topics: ['transition', transitionType, 'life-change'],
          });
          await Promise.resolve();
          return response;
        },
      }),
  };
}

function formatTransitionStage(whatTheyreExperiencing: string): string {
  const stage = identifyTransitionStage(whatTheyreExperiencing);
  const stageInfo = TRANSITION_STAGES[stage];

  let response = `**It sounds like you might be in "${stageInfo.name}"**\n\n`;
  response += `${stageInfo.description}\n\n**Signs of this stage:**\n`;
  stageInfo.signs.forEach((sign) => {
    response += `• ${sign}\n`;
  });
  response += `\n**What you might need right now:**\n`;
  stageInfo.needs.forEach((need) => {
    response += `• ${need}\n`;
  });
  response += `\n**Something to know:**\n*"${stageInfo.guidance}"*\n\n`;

  if (stage === 'ending') {
    response += `The Neutral Zone will come, and then eventually, a New Beginning. But don't rush the ending - it has its own work to do.`;
  } else if (stage === 'neutral_zone') {
    response += `This in-between space can feel endless, but it's where the real transformation happens. Trust the process.`;
  } else {
    response += `New beginnings are tender. Protect this new growth while it establishes roots.`;
  }
  return response;
}

function buildTransitionStage(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'transitionStage',
    name: 'Transition Stage',
    description: 'Help identify where user is in the transition process',
    domain: 'life-transitions',
    additionalDomains: ['second-chances', 'grief', 'meaning'],
    tags: ['life-transitions', 'stages', 'understanding', 'bridges-model'],
    create: (_ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('transitionStage'),
        parameters: z.object({
          whatTheyreExperiencing: z
            .string()
            .describe("What they're experiencing in this transition"),
          howLongInTransition: z
            .string()
            .optional()
            .describe("How long they've been in transition"),
        }),
        execute: async ({ whatTheyreExperiencing }) => {
          await Promise.resolve();
          return formatTransitionStage(whatTheyreExperiencing);
        },
      }),
  };
}

export function createRecognitionTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [buildAcknowledgeTransition(tool), buildTransitionStage(tool)];
}
