/**
 * Second Chances Domain Tools
 *
 * Tools for supporting fresh starts, reinvention, and rebuilding after
 * setbacks, failures, or life disruptions. Formatters live in sibling modules.
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import { createDomainExport } from '../../registry/loader.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { isLifeCoachAnalyticsEnabled, trackToolUsage } from '../shared/index.js';
import {
  persistKeyMoment,
  persistTrackedItem,
  type ToolCtxWithUserData,
} from '../shared/persistence.js';
import {
  formatAcknowledgeWhatWas,
  formatReadinessAssessment,
  formatWhatToKeep,
} from './assessment-handlers.js';
import {
  formatHoldHope,
  formatJourneyCheckIn,
  formatRemindOfProgress,
  formatSecondChanceWisdom,
} from './companion-wisdom-handlers.js';
import {
  formatBuildCourage,
  formatCelebrateTinyWins,
  formatProcessGrief,
} from './emotional-handlers.js';
import {
  formatComebackPlan,
  formatFirstStep,
  formatIdentifySupports,
} from './planning-handlers.js';
import { formatFindTheLessons, formatReframeNarrative } from './story-handlers.js';

const assessReadinessForChangeDef: ToolDefinition = {
  id: 'assessReadinessForChange',
  name: 'Assess Readiness for Change',
  description: 'Evaluate where someone is in their readiness for a fresh start',
  domain: 'second-chances',
  additionalDomains: ['life-transitions', 'grief', 'meaning'],
  tags: ['second-chances', 'assessment', 'readiness', 'change'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('assessReadinessForChange'),
      parameters: z.object({
        changeType: z
          .enum([
            'career',
            'relationship',
            'financial',
            'identity',
            'return',
            'redemption',
            'general',
          ])
          .describe("What kind of second chance they're considering"),
        whatHappened: z
          .string()
          .optional()
          .describe('Brief description of what led to needing a fresh start'),
        howLongAgo: z.string().optional().describe('How long since the triggering event'),
        currentFeeling: z
          .enum(['stuck', 'scared', 'hopeful', 'numb', 'angry', 'exhausted', 'ready', 'unsure'])
          .optional(),
      }),
      execute: async (params) => {
        getLogger().info(
          {
            agentId: ctx.agentId,
            changeType: params.changeType,
            currentFeeling: params.currentFeeling,
          },
          'Assessing readiness for change'
        );
        return formatReadinessAssessment(params);
      },
    }),
};

const identifyWhatToKeepDef: ToolDefinition = {
  id: 'identifyWhatToKeep',
  name: 'Identify What to Keep',
  description: 'Discover what to carry forward from the past into the new chapter',
  domain: 'second-chances',
  tags: ['second-chances', 'reflection', 'values', 'identity'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('identifyWhatToKeep'),
      parameters: z.object({
        context: z.string().describe("What situation they're starting over from"),
        feelingAboutPast: z
          .enum(['all-bad', 'mixed', 'grateful-despite-pain', 'unsure'])
          .optional(),
      }),
      execute: async ({ feelingAboutPast }) => {
        getLogger().info({ agentId: ctx.agentId, feelingAboutPast }, 'Identifying what to keep');
        return formatWhatToKeep(feelingAboutPast);
      },
    }),
};

const acknowledgeWhatWasDef: ToolDefinition = {
  id: 'acknowledgeWhatWas',
  name: 'Acknowledge What Was',
  description: 'Honor and grieve what was lost before moving forward',
  domain: 'second-chances',
  tags: ['second-chances', 'grief', 'processing', 'loss'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('acknowledgeWhatWas'),
      parameters: z.object({
        whatWasLost: z.string().describe('What they lost or are leaving behind'),
        hasHadSpaceToGrieve: z
          .boolean()
          .optional()
          .describe("Whether they've had space to process the loss"),
        rushingToMoveOn: z
          .boolean()
          .optional()
          .describe('Whether they feel pressure to "get over it"'),
      }),
      execute: async ({ whatWasLost, hasHadSpaceToGrieve, rushingToMoveOn }, { ctx: toolCtx }) => {
        getLogger().info({ agentId: ctx.agentId, hasHadSpaceToGrieve }, 'Acknowledging what was');
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'second-chances',
          type: 'shared_vulnerability',
          summary: `Processing grief about: ${whatWasLost.substring(0, 100)}`,
          emotionalWeight: 'heavy',
          topics: ['grief', 'loss', 'second-chances', 'processing'],
        });
        return formatAcknowledgeWhatWas(whatWasLost, rushingToMoveOn);
      },
    }),
};

const reframeNarrativeDef: ToolDefinition = {
  id: 'reframeNarrative',
  name: 'Reframe Narrative',
  description: 'Help reshape the story of what happened from victim to author',
  domain: 'second-chances',
  tags: ['second-chances', 'narrative', 'reframe', 'story'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('reframeNarrative'),
      parameters: z.object({
        currentStory: z.string().describe('How they currently tell the story of what happened'),
        stuckPoint: z.string().optional().describe('Where they feel stuck in the narrative'),
      }),
      execute: async ({ currentStory, stuckPoint }) => {
        getLogger().info(
          { agentId: ctx.agentId, hasStuckPoint: !!stuckPoint },
          'Reframing narrative'
        );
        return formatReframeNarrative(currentStory, stuckPoint);
      },
    }),
};

const findTheLessonsDef: ToolDefinition = {
  id: 'findTheLessons',
  name: 'Find the Lessons',
  description: 'Extract wisdom from difficult experiences without toxic positivity',
  domain: 'second-chances',
  tags: ['second-chances', 'lessons', 'wisdom', 'reflection'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('findTheLessons'),
      parameters: z.object({
        experience: z.string().describe("The experience they're extracting lessons from"),
        readyForLessons: z
          .boolean()
          .optional()
          .describe('Whether they feel ready to look for lessons'),
      }),
      execute: async ({ experience, readyForLessons }) => {
        getLogger().info({ agentId: ctx.agentId, readyForLessons }, 'Finding the lessons');
        return formatFindTheLessons(experience, readyForLessons);
      },
    }),
};

const defineFirstStepDef: ToolDefinition = {
  id: 'defineFirstStep',
  name: 'Define First Step',
  description: 'Identify the smallest possible first step toward a fresh start',
  domain: 'second-chances',
  tags: ['second-chances', 'planning', 'action', 'first-step'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('defineFirstStep'),
      parameters: z.object({
        direction: z.string().describe('What direction they want to move in'),
        overwhelmLevel: z
          .enum(['very-overwhelmed', 'somewhat-overwhelmed', 'manageable', 'ready-to-go'])
          .optional(),
        energy: z.enum(['depleted', 'low', 'moderate', 'good']).optional(),
      }),
      execute: async ({ direction, overwhelmLevel, energy }, { ctx: toolCtx }) => {
        const tracker = isLifeCoachAnalyticsEnabled()
          ? trackToolUsage('defineFirstStep', 'second-chances', { agentId: ctx.agentId })
          : null;
        try {
          getLogger().info({ agentId: ctx.agentId, overwhelmLevel, energy }, 'Defining first step');
          const response = formatFirstStep({ direction, overwhelmLevel, energy });
          persistTrackedItem(toolCtx as ToolCtxWithUserData, {
            domain: 'second-chances',
            itemType: 'first_step_session',
            item: { direction, overwhelmLevel, energy },
            importance: 'medium',
          });
          tracker?.success({ direction, energy });
          return response;
        } catch (error) {
          tracker?.error(error instanceof Error ? error : String(error));
          throw error;
        }
      },
    }),
};

const createComebackPlanDef: ToolDefinition = {
  id: 'createComebackPlan',
  name: 'Create Comeback Plan',
  description: 'Develop a realistic plan for rebuilding',
  domain: 'second-chances',
  tags: ['second-chances', 'planning', 'comeback', 'rebuilding'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('createComebackPlan'),
      parameters: z.object({
        comebackType: z
          .enum(['career', 'financial', 'relationship', 'health', 'identity', 'general'])
          .describe("What area they're rebuilding"),
        startingPoint: z.string().describe('Honest assessment of where they are'),
        destination: z.string().optional().describe('Where they want to get to'),
        resources: z.array(z.string()).optional().describe('Resources they have'),
        constraints: z.array(z.string()).optional().describe("Constraints they're working with"),
      }),
      execute: async (params) => {
        getLogger().info(
          { agentId: ctx.agentId, comebackType: params.comebackType },
          'Creating comeback plan'
        );
        return formatComebackPlan(params);
      },
    }),
};

const identifySupportsDef: ToolDefinition = {
  id: 'identifySupports',
  name: 'Identify Supports',
  description: 'Map out the support system for a fresh start',
  domain: 'second-chances',
  tags: ['second-chances', 'support', 'relationships', 'resources'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('identifySupports'),
      parameters: z.object({
        currentSupport: z.string().optional().describe('Who/what currently supports them'),
        supportGaps: z.string().optional().describe('What support they feel is missing'),
        hardToAskForHelp: z.boolean().optional().describe('Whether they struggle to ask for help'),
      }),
      execute: async (params) => {
        getLogger().info(
          { agentId: ctx.agentId, hardToAskForHelp: params.hardToAskForHelp },
          'Identifying supports'
        );
        return formatIdentifySupports(params);
      },
    }),
};

const processGriefForWhatWasDef: ToolDefinition = {
  id: 'processGriefForWhatWas',
  name: 'Process Grief for What Was',
  description: 'Dedicated space for grieving what was lost',
  domain: 'second-chances',
  tags: ['second-chances', 'grief', 'processing', 'emotions'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('processGriefForWhatWas'),
      parameters: z.object({
        loss: z.string().describe("What they're grieving"),
        griefExpression: z
          .enum(['crying', 'angry', 'numb', 'waves', 'avoiding', 'ready-to-process'])
          .optional(),
      }),
      execute: async ({ loss, griefExpression }) => {
        getLogger().info({ agentId: ctx.agentId, griefExpression }, 'Processing grief');
        return formatProcessGrief(loss, griefExpression);
      },
    }),
};

const buildCourageForWhatNextDef: ToolDefinition = {
  id: 'buildCourageForWhatNext',
  name: "Build Courage for What's Next",
  description: 'Cultivate courage for facing the unknown',
  domain: 'second-chances',
  tags: ['second-chances', 'courage', 'fear', 'moving-forward'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('buildCourageForWhatNext'),
      parameters: z.object({
        fearOf: z.string().describe("What they're afraid of"),
        whatCourageLooksLike: z
          .string()
          .optional()
          .describe('What taking the step would look like'),
        pastCourage: z.string().optional().describe('A time they showed courage before'),
      }),
      execute: async (params) => {
        getLogger().info(
          { agentId: ctx.agentId, hasPastCourage: !!params.pastCourage },
          'Building courage'
        );
        return formatBuildCourage(params);
      },
    }),
};

const celebrateTinyWinsDef: ToolDefinition = {
  id: 'celebrateTinyWins',
  name: 'Celebrate Tiny Wins',
  description: 'Recognize and celebrate progress, no matter how small',
  domain: 'second-chances',
  tags: ['second-chances', 'celebration', 'progress', 'wins'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('celebrateTinyWins'),
      parameters: z.object({
        win: z.string().describe('What they accomplished'),
        sizePerception: z
          .enum(['tiny', 'small', 'medium', 'big'])
          .optional()
          .describe('How big they think it is'),
        feelingAboutIt: z.string().optional(),
      }),
      execute: async ({ win, sizePerception, feelingAboutIt }, { ctx: toolCtx }) => {
        getLogger().info({ agentId: ctx.agentId, sizePerception }, 'Celebrating tiny win');
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'second-chances',
          type: 'milestone',
          summary: `Second chance win: ${win.substring(0, 100)}`,
          emotionalWeight: sizePerception === 'big' ? 'heavy' : 'medium',
          topics: ['second-chances', 'progress', 'win', 'celebration'],
        });
        return formatCelebrateTinyWins({ win, sizePerception, feelingAboutIt });
      },
    }),
};

const checkInOnJourneyDef: ToolDefinition = {
  id: 'checkInOnJourney',
  name: 'Check In on Journey',
  description: 'Regular check-in on the fresh start journey',
  domain: 'second-chances',
  tags: ['second-chances', 'check-in', 'journey', 'progress'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('checkInOnJourney'),
      parameters: z.object({
        timeSinceStart: z.string().optional().describe("How long they've been on this journey"),
        currentPhase: z
          .enum(['stabilizing', 'exploring', 'building', 'sustaining', 'struggling', 'unsure'])
          .optional(),
        biggestChallenge: z.string().optional(),
        smallestWin: z.string().optional(),
      }),
      execute: async (params) => {
        getLogger().info(
          { agentId: ctx.agentId, currentPhase: params.currentPhase },
          'Checking in on journey'
        );
        return formatJourneyCheckIn(params);
      },
    }),
};

const holdHopeWhenCantDef: ToolDefinition = {
  id: 'holdHopeWhenCant',
  name: "Hold Hope When Can't",
  description: "Hold hope for someone when they can't hold it themselves",
  domain: 'second-chances',
  tags: ['second-chances', 'hope', 'support', 'dark-times'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('holdHopeWhenCant'),
      parameters: z.object({
        whatFeelsHopeless: z.string().describe('What feels hopeless to them'),
        howLongFeeling: z.string().optional().describe("How long they've felt this way"),
      }),
      execute: async ({ whatFeelsHopeless, howLongFeeling }, { ctx: toolCtx }) => {
        getLogger().info({ agentId: ctx.agentId }, 'Holding hope for user');
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'second-chances',
          type: 'concern',
          summary: 'User expressed hopelessness - provided hope holding',
          emotionalWeight: 'heavy',
          topics: ['hopelessness', 'support', 'second-chances'],
        });
        return formatHoldHope(whatFeelsHopeless, howLongFeeling);
      },
    }),
};

const remindOfProgressDef: ToolDefinition = {
  id: 'remindOfProgress',
  name: 'Remind of Progress',
  description: "Remind user how far they've come on their journey",
  domain: 'second-chances',
  tags: ['second-chances', 'progress', 'reminder', 'reflection'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('remindOfProgress'),
      parameters: z.object({
        whereyStarted: z.string().describe('Where they started this journey'),
        whereTheyAreNow: z.string().describe('Where they are now'),
        feelingStuck: z.boolean().optional().describe('Whether they feel stuck'),
      }),
      execute: async ({ whereyStarted: whereTheyStarted, whereTheyAreNow, feelingStuck }) => {
        getLogger().info({ agentId: ctx.agentId, feelingStuck }, 'Reminding of progress');
        return formatRemindOfProgress({ whereTheyStarted, whereTheyAreNow, feelingStuck });
      },
    }),
};

const shareSecondChanceWisdomDef: ToolDefinition = {
  id: 'shareSecondChanceWisdom',
  name: 'Share Second Chance Wisdom',
  description: 'Share inspiring wisdom about fresh starts and comebacks',
  domain: 'second-chances',
  tags: ['second-chances', 'wisdom', 'quotes', 'inspiration'],
  create: (ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('shareSecondChanceWisdom'),
      parameters: z.object({
        context: z
          .enum([
            'starting-over',
            'failure',
            'rock-bottom',
            'redemption',
            'healing',
            'resilience',
            'grief',
            'courage',
            'financial',
            'general',
          ])
          .describe('What context they need wisdom for'),
        wantStory: z.boolean().optional().describe('Whether they want a comeback story'),
      }),
      execute: async ({ context, wantStory }) => {
        getLogger().info(
          { agentId: ctx.agentId, context, wantStory },
          'Sharing second chance wisdom'
        );
        return formatSecondChanceWisdom(context, wantStory);
      },
    }),
};

const secondChanceTools: ToolDefinition[] = [
  assessReadinessForChangeDef,
  identifyWhatToKeepDef,
  acknowledgeWhatWasDef,
  reframeNarrativeDef,
  findTheLessonsDef,
  defineFirstStepDef,
  createComebackPlanDef,
  identifySupportsDef,
  processGriefForWhatWasDef,
  buildCourageForWhatNextDef,
  celebrateTinyWinsDef,
  checkInOnJourneyDef,
  holdHopeWhenCantDef,
  remindOfProgressDef,
  shareSecondChanceWisdomDef,
];

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'second-chances',
  secondChanceTools
);

export default getToolDefinitions;
