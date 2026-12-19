/**
 * Coaching & Support Domain Tools
 *
 * Practical life coaching tools complementing self-compassion.
 * Response formatters live in sibling modules.
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import { createDomainExport } from '../../registry/loader.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import {
  formatBoundaryCoaching,
  formatCommunicationStrategy,
  formatConflictResolution,
} from './boundary-communication-handlers.js';
import {
  formatAddressPerfectionism,
  formatAffirmWorth,
  formatBurnoutCoaching,
  formatRestoreEnergy,
  formatSelfCompassionCoaching,
} from './compassion-energy-handlers.js';
import {
  formatAngerCoaching,
  formatElderCareSupport,
  formatHabitCoaching,
  formatParentingSupport,
  formatSleepSupport,
} from './family-habits-handlers.js';
import {
  formatDisciplineStrategy,
  formatMotivationCoaching,
  formatProcrastinationSupport,
} from './motivation-discipline-handlers.js';
import {
  formatBreakupSupport,
  formatDatingAdvice,
  formatDatingAppStrategy,
} from './relationship-dating-handlers.js';
import {
  formatAuthenticLiving,
  formatBuildSupportSystem,
  formatWellnessCheckin,
} from './support-wellness-handlers.js';

const log = getLogger();

const coachingSupportTools: ToolDefinition[] = [
  {
    id: 'motivationCoaching',
    name: 'Motivation Coaching',
    description: 'Help find and sustain motivation',
    domain: 'coaching-support',
    tags: ['motivation', 'coaching', 'support'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide motivation coaching based on what drives the user',
        parameters: z.object({
          area: z.string().optional().describe('Area needing motivation'),
          currentState: z
            .enum(['stuck', 'discouraged', 'procrastinating', 'overwhelmed', 'general'])
            .optional(),
        }),
        execute: async ({ area, currentState }) => {
          log.info({ agentId: ctx.agentId, areaLen: area?.length }, 'Motivation coaching');
          return formatMotivationCoaching(area, currentState);
        },
      }),
  },
  {
    id: 'disciplineStrategy',
    name: 'Discipline Strategy',
    description: 'Build discipline and consistency',
    domain: 'coaching-support',
    tags: ['discipline', 'consistency', 'habits'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help develop discipline strategies',
        parameters: z.object({
          area: z.string().optional().describe('Area needing discipline'),
          challenge: z.string().optional().describe('Main challenge with discipline'),
        }),
        execute: async ({ area, challenge }) => {
          log.info({ agentId: ctx.agentId, areaLen: area?.length }, 'Discipline strategy');
          return formatDisciplineStrategy(challenge);
        },
      }),
  },
  {
    id: 'procrastinationSupport',
    name: 'Procrastination Support',
    description: 'Overcome procrastination patterns',
    domain: 'coaching-support',
    tags: ['procrastination', 'productivity', 'support'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help overcome procrastination',
        parameters: z.object({
          task: z.string().optional().describe('Task being avoided'),
          reason: z.string().optional().describe('Why procrastinating if known'),
        }),
        execute: async ({ task, reason }) => {
          log.info({ agentId: ctx.agentId, taskLen: task?.length }, 'Procrastination support');
          return formatProcrastinationSupport(task, reason);
        },
      }),
  },
  {
    id: 'boundaryCoaching',
    name: 'Boundary Coaching',
    description: 'Learn to set and maintain healthy boundaries',
    domain: 'coaching-support',
    tags: ['boundaries', 'relationships', 'coaching'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help with setting and maintaining boundaries',
        parameters: z.object({
          relationship: z.string().optional().describe('Relationship needing boundaries'),
          situation: z.string().optional().describe('Specific situation'),
        }),
        execute: async ({ relationship, situation }) => {
          log.info({ agentId: ctx.agentId, relLen: relationship?.length }, 'Boundary coaching');
          return formatBoundaryCoaching(relationship, situation);
        },
      }),
  },
  {
    id: 'communicationStrategy',
    name: 'Communication Strategy',
    description: 'Develop better communication approaches',
    domain: 'coaching-support',
    tags: ['communication', 'relationships', 'strategy'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help develop communication strategies',
        parameters: z.object({
          context: z.string().optional().describe('Communication context'),
          challenge: z.string().optional().describe('Communication challenge'),
        }),
        execute: async ({ context, challenge }) => {
          log.info({ agentId: ctx.agentId, ctxLen: context?.length }, 'Communication strategy');
          return formatCommunicationStrategy(context, challenge);
        },
      }),
  },
  {
    id: 'conflictResolution',
    name: 'Conflict Resolution',
    description: 'Navigate and resolve conflicts',
    domain: 'coaching-support',
    tags: ['conflict', 'relationships', 'resolution'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help navigate conflict situations',
        parameters: z.object({
          parties: z.string().optional().describe('Who is involved'),
          issue: z.string().optional().describe('Core issue'),
        }),
        execute: async ({ parties, issue }) => {
          log.info({ agentId: ctx.agentId, partiesLen: parties?.length }, 'Conflict guidance');
          return formatConflictResolution(issue);
        },
      }),
  },
  {
    id: 'selfCompassionCoaching',
    name: 'Self-Compassion Coaching',
    description: 'Develop self-compassion practices',
    domain: 'coaching-support',
    tags: ['self-compassion', 'mindfulness', 'coaching'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Guide self-compassion practice',
        parameters: z.object({
          situation: z.string().optional().describe('Current difficult situation'),
          innerCritic: z.string().optional().describe('What the inner critic is saying'),
        }),
        execute: async ({ situation, innerCritic }) => {
          log.info({ agentId: ctx.agentId }, 'Providing self-compassion coaching');
          return formatSelfCompassionCoaching(situation, innerCritic);
        },
      }),
  },
  {
    id: 'affirmWorth',
    name: 'Affirm Worth',
    description: 'Reconnect with inherent self-worth',
    domain: 'coaching-support',
    tags: ['self-worth', 'affirmation', 'support'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help affirm self-worth',
        parameters: z.object({
          struggle: z.string().optional().describe('What is challenging self-worth'),
        }),
        execute: async ({ struggle }) => {
          log.info({ agentId: ctx.agentId }, 'Affirming worth');
          return formatAffirmWorth(struggle);
        },
      }),
  },
  {
    id: 'addressPerfectionism',
    name: 'Address Perfectionism',
    description: 'Work with perfectionist patterns',
    domain: 'coaching-support',
    tags: ['perfectionism', 'self-compassion', 'growth'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help address perfectionism',
        parameters: z.object({
          area: z.string().optional().describe('Area where perfectionism shows up'),
        }),
        execute: async ({ area }) => {
          log.info({ agentId: ctx.agentId, areaLength: area?.length }, 'Addressing perfectionism');
          return formatAddressPerfectionism(area);
        },
      }),
  },
  {
    id: 'burnoutCoaching',
    name: 'Burnout Coaching',
    description: 'Support burnout recovery and prevention',
    domain: 'coaching-support',
    tags: ['burnout', 'recovery', 'energy'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide burnout support and coaching',
        parameters: z.object({
          severity: z.enum(['early-signs', 'moderate', 'severe', 'recovering']).optional(),
          mainSymptom: z.string().optional().describe('Primary symptom'),
        }),
        execute: async ({ severity, mainSymptom }) => {
          log.info({ agentId: ctx.agentId, severity }, 'Providing burnout coaching');
          return formatBurnoutCoaching(severity, mainSymptom);
        },
      }),
  },
  {
    id: 'restoreEnergy',
    name: 'Restore Energy',
    description: 'Strategies for energy restoration',
    domain: 'coaching-support',
    tags: ['energy', 'restoration', 'self-care'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help restore energy levels',
        parameters: z.object({
          energyLevel: z.enum(['depleted', 'low', 'moderate', 'need-boost']).optional(),
          timeAvailable: z.string().optional().describe('Time available for restoration'),
        }),
        execute: async ({ energyLevel, timeAvailable }) => {
          log.info({ agentId: ctx.agentId, energyLevel }, 'Restoring energy');
          return formatRestoreEnergy(energyLevel, timeAvailable);
        },
      }),
  },
  {
    id: 'parentingSupport',
    name: 'Parenting Support',
    description: 'Support for parenting challenges',
    domain: 'coaching-support',
    tags: ['parenting', 'family', 'support'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide parenting support and guidance',
        parameters: z.object({
          childAge: z.string().optional().describe('Age of child'),
          challenge: z.string().optional().describe('Parenting challenge'),
        }),
        execute: async ({ childAge, challenge }) => {
          log.info({ agentId: ctx.agentId, ageLen: childAge?.length }, 'Parenting support');
          return formatParentingSupport(childAge, challenge);
        },
      }),
  },
  {
    id: 'elderCareSupport',
    name: 'Elder Care Support',
    description: 'Support for caring for aging parents',
    domain: 'coaching-support',
    tags: ['eldercare', 'caregiving', 'family'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide elder care support',
        parameters: z.object({
          situation: z.string().optional().describe('Caregiving situation'),
          challenge: z.string().optional().describe('Main challenge'),
        }),
        execute: async ({ challenge }) => {
          log.info({ agentId: ctx.agentId }, 'Providing elder care support');
          return formatElderCareSupport(challenge);
        },
      }),
  },
  {
    id: 'habitCoaching',
    name: 'Habit Coaching',
    description: 'Comprehensive habit formation coaching',
    domain: 'coaching-support',
    tags: ['habits', 'coaching', 'behavior-change'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide habit coaching',
        parameters: z.object({
          habitType: z.enum(['build', 'break', 'modify']).optional(),
          habit: z.string().optional().describe('The habit in question'),
        }),
        execute: async ({ habitType, habit }) => {
          log.info(
            { agentId: ctx.agentId, habitType, habitLength: habit?.length },
            'Habit coaching'
          );
          return formatHabitCoaching(habitType, habit);
        },
      }),
  },
  {
    id: 'sleepSupport',
    name: 'Sleep Support',
    description: 'Support for improving sleep',
    domain: 'coaching-support',
    tags: ['sleep', 'wellness', 'support'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide sleep improvement support',
        parameters: z.object({
          issue: z.string().optional().describe('Sleep issue'),
          currentPattern: z.string().optional().describe('Current sleep pattern'),
        }),
        execute: async ({ issue }) => {
          log.info({ agentId: ctx.agentId, issueLength: issue?.length }, 'Providing sleep support');
          return formatSleepSupport(issue);
        },
      }),
  },
  {
    id: 'angerCoaching',
    name: 'Anger Coaching',
    description: 'Healthy anger management coaching',
    domain: 'coaching-support',
    tags: ['anger', 'emotions', 'coaching'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide anger management coaching',
        parameters: z.object({
          trigger: z.string().optional().describe('What triggered the anger'),
          frequency: z.enum(['occasional', 'frequent', 'constant']).optional(),
        }),
        execute: async ({ trigger }) => {
          log.info({ agentId: ctx.agentId, triggerLen: trigger?.length }, 'Anger coaching');
          return formatAngerCoaching(trigger);
        },
      }),
  },
  {
    id: 'breakupSupport',
    name: 'Breakup Support',
    description: 'Support through relationship endings',
    domain: 'coaching-support',
    tags: ['breakup', 'relationships', 'support'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide breakup support',
        parameters: z.object({
          timeframe: z.string().optional().describe('How recent'),
          initiated: z.enum(['me', 'them', 'mutual']).optional(),
        }),
        execute: async ({ timeframe }) => {
          log.info({ agentId: ctx.agentId, tfLen: timeframe?.length }, 'Breakup support');
          return formatBreakupSupport(timeframe);
        },
      }),
  },
  {
    id: 'datingAdvice',
    name: 'Dating Advice',
    description: 'Support for dating and new relationships',
    domain: 'coaching-support',
    tags: ['dating', 'relationships', 'advice'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide dating advice',
        parameters: z.object({
          situation: z.string().optional().describe('Dating situation'),
          concern: z.string().optional().describe('Specific concern'),
        }),
        execute: async ({ situation, concern }) => {
          log.info(
            { agentId: ctx.agentId, sitLength: situation?.length },
            'Providing dating advice'
          );
          return formatDatingAdvice(situation, concern);
        },
      }),
  },
  {
    id: 'datingAppStrategy',
    name: 'Dating App Strategy',
    description: 'Optimize dating app experience',
    domain: 'coaching-support',
    tags: ['dating', 'apps', 'strategy'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Provide dating app strategy',
        parameters: z.object({
          app: z.string().optional().describe('Which app'),
          challenge: z.string().optional().describe('Main challenge'),
        }),
        execute: async ({ app, challenge }) => {
          log.info(
            { agentId: ctx.agentId, appLength: app?.length },
            'Providing dating app strategy'
          );
          return formatDatingAppStrategy(challenge);
        },
      }),
  },
  {
    id: 'buildSupportSystem',
    name: 'Build Support System',
    description: 'Develop a support network',
    domain: 'coaching-support',
    tags: ['support', 'community', 'connection'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Help build a support system',
        parameters: z.object({
          currentState: z
            .enum(['isolated', 'few-connections', 'moderate', 'rebuilding'])
            .optional(),
          need: z.string().optional().describe('Type of support needed'),
        }),
        execute: async ({ currentState, need }) => {
          log.info({ agentId: ctx.agentId, currentState }, 'Building support system');
          return formatBuildSupportSystem(currentState, need);
        },
      }),
  },
  {
    id: 'authenticLiving',
    name: 'Authentic Living',
    description: 'Living true to yourself',
    domain: 'coaching-support',
    tags: ['authenticity', 'values', 'self'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Guide authentic living',
        parameters: z.object({
          challenge: z.string().optional().describe('Authenticity challenge'),
        }),
        execute: async ({ challenge }) => {
          log.info({ agentId: ctx.agentId }, 'Guiding authentic living');
          return formatAuthenticLiving(challenge);
        },
      }),
  },
  {
    id: 'wellnessCheckin',
    name: 'Wellness Check-in',
    description: 'Comprehensive wellness assessment',
    domain: 'coaching-support',
    tags: ['wellness', 'assessment', 'self-care'],
    create: (ctx: ToolContext): Tool =>
      llm.tool({
        description: 'Conduct a wellness check-in',
        parameters: z.object({
          focus: z.enum(['full', 'physical', 'mental', 'social', 'spiritual']).optional(),
        }),
        execute: async ({ focus }) => {
          log.info({ agentId: ctx.agentId, focus }, 'Conducting wellness check-in');
          return formatWellnessCheckin(focus);
        },
      }),
  },
];

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'coaching-support',
  coachingSupportTools
);

export default getToolDefinitions;
