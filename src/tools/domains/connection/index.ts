/**
 * Loneliness & Connection Domain Tools
 *
 * Declarative tool schemas and persistence/cross-persona wiring live here;
 * static reference data and response formatters live in sibling modules.
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { addCrossPersonaInsight } from '../../../services/cross-persona-insights.js';
import { buildNetworkContext } from '../../../services/superhuman/relationship-network.js';
import { getLogger } from '../../../utils/safe-logger.js';
import { createDomainExport } from '../../registry/loader.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import {
  persistKeyMoment,
  persistTrackedItem,
  type ToolCtxWithUserData,
} from '../shared/persistence.js';
import {
  formatAssessConnectionHealth,
  formatBalanceAloneAndTogether,
  formatCreateBelonging,
  formatFindYourPeople,
} from './belonging-balance-handlers.js';
import {
  formatMaintainFriendships,
  formatMakeAdultFriends,
  formatMoveFromAcquaintanceToFriend,
  formatRecognizeToxicFriendship,
} from './friendship-handlers.js';
import {
  formatAcknowledgeLoneliness,
  formatExploreLonelinessType,
  formatSitWithLoneliness,
} from './loneliness-handlers.js';
import {
  formatMayaConcernShared,
  formatShareConnectionWisdom,
  formatSharedConnectionInsight,
  formatSmallActsOfConnection,
} from './rituals-wisdom-handlers.js';

const connectionTools: ToolDefinition[] = [
  {
    id: 'acknowledgeLoneliness',
    name: 'Acknowledge Loneliness',
    description: 'Validate and sit with loneliness without rushing to fix it',
    domain: 'connection',
    additionalDomains: ['second-chances', 'meaning', 'presence'],
    tags: ['connection', 'loneliness', 'validation', 'presence'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('acknowledgeLoneliness'),
        parameters: z.object({
          howLonelyFeels: z.string().describe('What their loneliness feels like'),
          howLong: z.string().optional().describe("How long they've felt this way"),
          whatTheyveTriед: z.string().optional().describe("What they've tried"),
        }),
        execute: async ({ howLonelyFeels, howLong, whatTheyveTriед }) => {
          getLogger().info(
            { agentId: ctx.agentId, hasHowLong: !!howLong },
            'Acknowledging loneliness'
          );
          return formatAcknowledgeLoneliness(howLonelyFeels, howLong, whatTheyveTriед);
        },
      }),
  },
  {
    id: 'exploreLonelinessType',
    name: 'Explore Loneliness Type',
    description: 'Help identify what type of loneliness someone is experiencing',
    domain: 'connection',
    tags: ['connection', 'loneliness', 'assessment', 'understanding'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('exploreLonelinessType'),
        parameters: z.object({
          symptoms: z.string().describe('How their loneliness manifests'),
          whatsMissing: z.string().optional().describe('What they feel is missing'),
        }),
        execute: async ({ symptoms, whatsMissing }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Exploring loneliness type');
          return formatExploreLonelinessType(symptoms, whatsMissing);
        },
      }),
  },
  {
    id: 'sitWithLoneliness',
    name: 'Sit With Loneliness',
    description: 'Companion presence for moments of acute loneliness',
    domain: 'connection',
    tags: ['connection', 'loneliness', 'presence', 'companionship'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('sitWithLoneliness'),
        parameters: z.object({
          rightNow: z.string().describe("What they're feeling right now"),
          timeOfDay: z.enum(['late-night', 'morning', 'afternoon', 'evening']).optional(),
        }),
        execute: async ({ rightNow, timeOfDay }, { ctx: toolCtx }) => {
          getLogger().info({ agentId: ctx.agentId, timeOfDay }, 'Sitting with loneliness');
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'connection',
            type: 'concern',
            summary: 'User experiencing acute loneliness - provided presence',
            emotionalWeight: 'heavy',
            topics: ['loneliness', 'presence', 'connection'],
          });
          return formatSitWithLoneliness(rightNow, timeOfDay);
        },
      }),
  },
  {
    id: 'makeAdultFriends',
    name: 'Make Adult Friends',
    description: 'Navigate the surprisingly hard skill of making friends after childhood',
    domain: 'connection',
    tags: ['connection', 'friendship', 'adult', 'social'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('makeAdultFriends'),
        parameters: z.object({
          mainBarrier: z
            .enum(['time', 'proximity', 'vulnerability', 'depth', 'energy', 'unsure'])
            .describe('What feels like the biggest barrier'),
          currentSituation: z.string().optional().describe('Their current social situation'),
        }),
        execute: async ({ mainBarrier, currentSituation }) => {
          getLogger().info({ agentId: ctx.agentId, mainBarrier }, 'Helping make adult friends');
          return formatMakeAdultFriends(mainBarrier, currentSituation);
        },
      }),
  },
  {
    id: 'maintainFriendships',
    name: 'Maintain Friendships',
    description: 'Keep existing friendships alive despite busy adult life',
    domain: 'connection',
    tags: ['connection', 'friendship', 'maintenance', 'rituals'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('maintainFriendships'),
        parameters: z.object({
          friendshipStatus: z.string().describe('Status of friendships they want to maintain'),
          barrier: z.string().optional().describe("What's getting in the way"),
        }),
        execute: async ({ friendshipStatus, barrier }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Helping maintain friendships');
          return formatMaintainFriendships(friendshipStatus, barrier);
        },
      }),
  },
  {
    id: 'moveFromAcquaintanceToFriend',
    name: 'Move From Acquaintance to Friend',
    description: 'Move from acquaintance to real friend through vulnerability',
    domain: 'connection',
    tags: ['connection', 'friendship', 'depth', 'vulnerability', 'acquaintance'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('moveFromAcquaintanceToFriend'),
        parameters: z.object({
          currentState: z.string().describe('Current state of the relationship'),
          whatTheyWant: z.string().describe('What they hope the friendship could become'),
          whatHoldsBack: z.string().optional().describe('What holds them back from going deeper'),
        }),
        execute: async ({ currentState, whatTheyWant, whatHoldsBack }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Helping deepen friendship');
          return formatMoveFromAcquaintanceToFriend(currentState, whatTheyWant, whatHoldsBack);
        },
      }),
  },
  {
    id: 'recognizeToxicFriendship',
    name: 'Recognize Toxic Friendship',
    description: 'Identify when a friendship is harmful rather than healthy',
    domain: 'connection',
    tags: ['connection', 'friendship', 'boundaries', 'toxic'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('recognizeToxicFriendship'),
        parameters: z.object({
          situation: z.string().describe('The friendship situation'),
          howTheyFeel: z.string().describe('How they feel after time with this person'),
          whatWorries: z.string().optional().describe('What worries them about the friendship'),
        }),
        execute: async ({ situation, howTheyFeel, whatWorries }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Helping recognize toxic friendship');
          return formatRecognizeToxicFriendship(situation, howTheyFeel, whatWorries);
        },
      }),
  },
  {
    id: 'findYourPeople',
    name: 'Find Your People',
    description: 'Help discover where your community might be',
    domain: 'connection',
    tags: ['connection', 'belonging', 'community', 'tribe'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('findYourPeople'),
        parameters: z.object({
          whatMatters: z.string().describe('What matters most to them'),
          interests: z.array(z.string()).optional().describe('Their interests'),
          identities: z.array(z.string()).optional().describe('Important parts of their identity'),
          whatTheyveTriед: z.string().optional().describe("What they've tried"),
        }),
        execute: async ({ whatMatters, interests, identities, whatTheyveTriед }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Helping find their people');
          return formatFindYourPeople(whatMatters, interests, identities, whatTheyveTriед);
        },
      }),
  },
  {
    id: 'createBelonging',
    name: 'Create Belonging',
    description: 'Build belonging where you are rather than searching for it',
    domain: 'connection',
    tags: ['connection', 'belonging', 'creation', 'home'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('createBelonging'),
        parameters: z.object({
          currentContext: z
            .string()
            .describe('Where they currently are (work, neighborhood, etc.)'),
          whatsMissing: z.string().describe('What belonging would feel like'),
        }),
        execute: async ({ currentContext, whatsMissing }) => {
          getLogger().info({ agentId: ctx.agentId }, 'Helping create belonging');
          return formatCreateBelonging(currentContext, whatsMissing);
        },
      }),
  },
  {
    id: 'assessConnectionHealth',
    name: 'Assess Connection Health',
    description: "Evaluate the health of someone's social connections",
    domain: 'connection',
    tags: ['connection', 'assessment', 'health', 'relationships'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('assessConnectionHealth'),
        parameters: z.object({
          selfAssessment: z
            .enum(['isolated', 'somewhat-connected', 'well-connected', 'unsure'])
            .describe("How they'd describe their connection level"),
        }),
        execute: async ({ selfAssessment }, { ctx: toolCtx }) => {
          getLogger().info({ agentId: ctx.agentId, selfAssessment }, 'Assessing connection health');
          persistTrackedItem(toolCtx as ToolCtxWithUserData, {
            domain: 'connection',
            itemType: 'connection_assessment',
            item: { selfAssessment },
            importance: 'medium',
          });
          return formatAssessConnectionHealth(selfAssessment);
        },
      }),
  },
  {
    id: 'balanceAloneAndTogether',
    name: 'Balance Alone and Together',
    description: 'Find the right balance between solitude and connection',
    domain: 'connection',
    tags: ['connection', 'solitude', 'balance', 'introvert'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('balanceAloneAndTogether'),
        parameters: z.object({
          currentBalance: z.string().describe('Their current balance'),
          energyPattern: z
            .enum(['energized-by-people', 'drained-by-people', 'depends', 'unsure'])
            .optional(),
          whatFeelsOff: z.string().optional().describe('What feels off about their balance'),
        }),
        execute: async ({ currentBalance, energyPattern, whatFeelsOff }) => {
          getLogger().info({ agentId: ctx.agentId, energyPattern }, 'Balancing alone and together');
          return formatBalanceAloneAndTogether(currentBalance, energyPattern, whatFeelsOff);
        },
      }),
  },
  {
    id: 'smallActsOfConnection',
    name: 'Small Acts of Connection',
    description: 'Suggest tiny, doable connection practices',
    domain: 'connection',
    tags: ['connection', 'rituals', 'small-acts', 'practical'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('smallActsOfConnection'),
        parameters: z.object({
          timeAvailable: z
            .enum(['2-minutes', '15-minutes', '1-hour', 'more'])
            .describe('How much time they have'),
          energyLevel: z.enum(['low', 'medium', 'high']).optional(),
          preference: z.enum(['text-based', 'voice', 'in-person', 'any']).optional(),
        }),
        execute: async ({ timeAvailable, energyLevel }) => {
          getLogger().info(
            { agentId: ctx.agentId, timeAvailable, energyLevel },
            'Suggesting small acts of connection'
          );
          return formatSmallActsOfConnection(timeAvailable, energyLevel);
        },
      }),
  },
  {
    id: 'shareConnectionWisdom',
    name: 'Share Connection Wisdom',
    description: 'Share wisdom about connection, loneliness, and belonging',
    domain: 'connection',
    tags: ['connection', 'wisdom', 'quotes', 'inspiration'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('shareConnectionWisdom'),
        parameters: z.object({
          context: z
            .enum([
              'importance',
              'intimate-loneliness',
              'modern-loneliness',
              'solitude-vs-loneliness',
              'friendship',
              'belonging',
              'general',
            ])
            .describe('What context they need wisdom for'),
        }),
        execute: async ({ context }) => {
          getLogger().info({ agentId: ctx.agentId, context }, 'Sharing connection wisdom');
          return formatShareConnectionWisdom(context);
        },
      }),
  },
  {
    id: 'shareConnectionInsight',
    name: 'Share Connection Insight',
    description: 'Share connection/loneliness insight with another team member',
    domain: 'connection',
    tags: ['cross-persona', 'connection', 'team'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('shareConnectionInsight'),
        parameters: z.object({
          targetPersona: z
            .enum(['maya', 'jordan', 'nayan', 'ferni', 'all'])
            .describe('Who should know this'),
          insight: z.string().describe('The connection-related insight'),
          actionable: z.boolean().describe('Is there something specific they can help with?'),
        }),
        execute: async ({ targetPersona, insight, actionable }) => {
          getLogger().info({ agentId: ctx.agentId, targetPersona }, 'Sharing connection insight');
          try {
            addCrossPersonaInsight(ctx.userId, {
              source: 'ferni',
              target: targetPersona,
              content: `Connection insight: ${insight} | Actionable: ${actionable}`,
              priority: actionable ? 'high' : 'normal',
              category: 'connection',
              proactive: true,
              oneTime: false,
            });
            return formatSharedConnectionInsight(targetPersona);
          } catch (error) {
            getLogger().error({ error }, 'Failed to share connection insight');
            return "I'll keep this in mind as we work together.";
          }
        },
      }),
  },
  {
    id: 'getRelationshipNetworkContext',
    name: 'Get Relationship Network Context',
    description: "Get context about the user's relationship network from superhuman services",
    domain: 'connection',
    tags: ['cross-persona', 'relationships', 'network'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('getRelationshipNetworkContext'),
        parameters: z.object({}),
        execute: async () => {
          getLogger().info({ agentId: ctx.agentId }, 'Getting relationship network context');
          try {
            const networkContext = await buildNetworkContext(ctx.userId);
            if (!networkContext || networkContext === '') {
              return "I don't have detailed relationship network data yet. As we talk more about the people in your life, I'll remember them.";
            }
            return `**Your Relationship Network**\n\n${networkContext}\n\nThis context helps me understand your social world better. Who's on your mind today?`;
          } catch (error) {
            getLogger().error({ error }, 'Failed to get relationship network');
            return "Let's talk about the people in your life. I'll remember what you share.";
          }
        },
      }),
  },
  {
    id: 'flagConnectionConcernForMaya',
    name: 'Flag Connection Concern for Maya',
    description:
      'Alert Maya when connection struggles might benefit from habit-based interventions',
    domain: 'connection',
    tags: ['cross-persona', 'habits', 'maya'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: getToolDescription('flagConnectionConcernForMaya'),
        parameters: z.object({
          concern: z.string().describe('The connection concern'),
          suggestedHabit: z.string().optional().describe('What kind of habit might help'),
          urgency: z.enum(['low', 'medium', 'high']).describe('How urgent is this'),
        }),
        execute: async ({ concern, suggestedHabit, urgency }) => {
          getLogger().info(
            { agentId: ctx.agentId, concern, urgency },
            'Flagging connection concern for Maya'
          );
          try {
            let content = `Connection concern: ${concern}`;
            if (suggestedHabit) {
              content += ` | Suggested habit approach: ${suggestedHabit}`;
            }
            addCrossPersonaInsight(ctx.userId, {
              source: 'ferni',
              target: 'maya',
              content,
              priority: urgency === 'high' ? 'high' : 'normal',
              category: 'connection_habit',
              proactive: true,
              oneTime: false,
            });
            return formatMayaConcernShared(suggestedHabit);
          } catch (error) {
            getLogger().error({ error }, 'Failed to flag concern for Maya');
            return "I'll remember this. Building connection is a practice, not an event.";
          }
        },
      }),
  },
];

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'connection',
  connectionTools
);

export default getToolDefinitions;
