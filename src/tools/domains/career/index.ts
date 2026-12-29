/**
 * Career & Professional Development Domain Tools
 *
 * Declarative tool schemas and persistence/analytics wiring live here;
 * static reference data and response formatters live in sibling modules.
 */

import { defineTool } from '../../ports/tool-factory.js';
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
  formatCareerSatisfaction,
  formatClarifyCareerGoals,
  formatExploreGrowthAreas,
  formatTrackJobApplication,
} from './assessment-jobsearch-handlers.js';
import { formatCreateLearningPath, formatExpandNetwork } from './development-handlers.js';
import {
  formatJobSearchStrategy,
  formatPracticeInterview,
  formatPrepareSTARStories,
  formatResearchSalary,
  formatRolePlayNegotiation,
} from './interview-negotiation-handlers.js';
import {
  formatAssessBurnout,
  formatPlanCareerTransition,
  formatSetWorkBoundary,
} from './wellbeing-transition-handlers.js';

const careerTools: ToolDefinition[] = [
  {
    id: 'assessCareerSatisfaction',
    name: 'Assess Career Satisfaction',
    description: 'Evaluate satisfaction with current role and career',
    domain: 'career',
    tags: ['career', 'assessment', 'satisfaction'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('assessCareerSatisfaction'),
        parameters: z.object({
          currentRole: z.string().optional().describe('Current job title or role'),
          yearsInRole: z.number().optional().describe('Years in current role'),
          specificConcern: z.string().optional().describe('Specific area of concern'),
        }),
        execute: async ({ currentRole, yearsInRole, specificConcern }) => {
          getLogger().info({ agentId: ctx.agentId, roleLen: currentRole?.length }, 'Career check');
          return formatCareerSatisfaction(currentRole, yearsInRole, specificConcern);
        },
      }),
  },
  {
    id: 'clarifyCareerGoals',
    name: 'Clarify Career Goals',
    description: 'Define and refine career aspirations',
    domain: 'career',
    tags: ['career', 'goals', 'planning'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('clarifyCareerGoals'),
        parameters: z.object({
          timeHorizon: z
            .enum(['1-year', '3-year', '5-year', '10-year', 'unsure'])
            .describe('Time horizon'),
          clarity: z
            .enum(['no-idea', 'vague', 'somewhat-clear', 'clear'])
            .describe('Current clarity level'),
          values: z.array(z.string()).optional().describe('Career values if known'),
        }),
        execute: async ({ timeHorizon, clarity, values }) => {
          getLogger().info(
            { agentId: ctx.agentId, timeHorizon, clarity },
            'Clarifying career goals'
          );
          return formatClarifyCareerGoals(timeHorizon, clarity, values);
        },
      }),
  },
  {
    id: 'exploreGrowthAreas',
    name: 'Explore Growth Areas',
    description: 'Explore skills and areas for professional growth',
    domain: 'career',
    tags: ['career', 'skills', 'development', 'growth'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('exploreGrowthAreas'),
        parameters: z.object({
          currentRole: z.string().optional().describe('Current role'),
          targetRole: z.string().optional().describe('Role they aspire to'),
          currentSkills: z.array(z.string()).optional().describe('Skills they already have'),
        }),
        execute: async ({ currentRole, targetRole, currentSkills }) => {
          getLogger().info(
            { agentId: ctx.agentId, roleLen: currentRole?.length, targetLen: targetRole?.length },
            'Exploring growth areas'
          );
          return formatExploreGrowthAreas(currentRole, targetRole, currentSkills);
        },
      }),
  },
  {
    id: 'trackJobApplication',
    name: 'Track Job Application',
    description: 'Log and track job applications',
    domain: 'career',
    tags: ['career', 'job-search', 'applications', 'tracking'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('trackJobApplication'),
        parameters: z.object({
          action: z.enum(['add', 'update', 'review', 'stats']).describe('What to do'),
          company: z.string().optional().describe('Company name'),
          role: z.string().optional().describe('Role title'),
          status: z
            .enum([
              'applied',
              'phone-screen',
              'interview-scheduled',
              'interviewed',
              'offer',
              'rejected',
              'withdrawn',
            ])
            .optional()
            .describe('Application status'),
          notes: z.string().optional().describe('Notes about the application'),
        }),
        execute: async ({ action, company, role, status, notes }, { ctx: toolCtx }) => {
          const tracker = isLifeCoachAnalyticsEnabled()
            ? trackToolUsage('trackJobApplication', 'career', { agentId: ctx.agentId })
            : null;
          try {
            getLogger().info(
              { agentId: ctx.agentId, action, companyLength: company?.length, status },
              'Tracking job application'
            );
            if (action === 'add' || action === 'update') {
              persistTrackedItem(toolCtx as ToolCtxWithUserData, {
                domain: 'career',
                itemType: 'job_application',
                item: { company, role, status: status || 'applied', notes, action },
                importance:
                  status === 'offer' || status === 'interview-scheduled' ? 'high' : 'medium',
              });
            }
            if (status === 'offer') {
              persistKeyMoment(toolCtx as ToolCtxWithUserData, {
                domain: 'career',
                type: 'milestone',
                summary: `Received job offer from ${company} for ${role}`,
                emotionalWeight: 'heavy',
                topics: ['career', 'job-search', 'milestone'],
              });
            }
            const response = formatTrackJobApplication(action, company, role, status, notes);
            tracker?.success({ action, status });
            return response;
          } catch (error) {
            tracker?.error(error instanceof Error ? error : String(error));
            throw error;
          }
        },
      }),
  },
  {
    id: 'suggestJobSearchStrategy',
    name: 'Suggest Job Search Strategy',
    description: 'Optimize job search approach',
    domain: 'career',
    tags: ['career', 'job-search', 'strategy'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('suggestJobSearchStrategy'),
        parameters: z.object({
          currentStatus: z
            .enum(['employed', 'unemployed', 'soon-leaving'])
            .describe('Current employment status'),
          urgency: z.enum(['urgent', 'active', 'passive']).describe('How urgent the search'),
          challenge: z
            .enum([
              'not-getting-interviews',
              'not-getting-offers',
              'dont-know-what-i-want',
              'changing-fields',
              'general-strategy',
            ])
            .optional()
            .describe('Main challenge'),
        }),
        execute: async ({ currentStatus, urgency, challenge }) => {
          getLogger().info(
            { agentId: ctx.agentId, currentStatus, urgency, challenge },
            'Suggesting job search strategy'
          );
          return formatJobSearchStrategy(currentStatus, urgency, challenge);
        },
      }),
  },
  {
    id: 'practiceInterview',
    name: 'Practice Interview',
    description: 'Practice interview questions with feedback',
    domain: 'career',
    tags: ['career', 'interview', 'practice', 'preparation'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('practiceInterview'),
        parameters: z.object({
          interviewType: z
            .enum(['behavioral', 'technical', 'culture-fit', 'case', 'executive'])
            .describe('Type of interview'),
          role: z.string().optional().describe('Role interviewing for'),
          mode: z.enum(['single-question', 'full-practice', 'feedback']).default('single-question'),
          previousAnswer: z
            .string()
            .optional()
            .describe('Their previous answer to get feedback on'),
        }),
        execute: async ({ interviewType, role, mode, previousAnswer }) => {
          getLogger().info({ agentId: ctx.agentId, interviewType, mode }, 'Practicing interview');
          return formatPracticeInterview(interviewType, role, mode, previousAnswer);
        },
      }),
  },
  {
    id: 'prepareSTARStories',
    name: 'Prepare STAR Stories',
    description: 'Develop behavioral interview stories',
    domain: 'career',
    tags: ['career', 'interview', 'STAR', 'stories'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('prepareSTARStories'),
        parameters: z.object({
          storyType: z
            .enum([
              'leadership',
              'challenge',
              'conflict',
              'failure',
              'achievement',
              'teamwork',
              'influence',
              'initiative',
            ])
            .describe('Type of story to develop'),
          roughIdea: z.string().optional().describe('Their rough story idea'),
        }),
        execute: async ({ storyType, roughIdea }) => {
          getLogger().info({ agentId: ctx.agentId, storyType }, 'Preparing STAR story');
          return formatPrepareSTARStories(storyType, roughIdea);
        },
      }),
  },
  {
    id: 'researchSalary',
    name: 'Research Salary',
    description: 'Research compensation for negotiation',
    domain: 'career',
    tags: ['career', 'salary', 'negotiation', 'research'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('researchSalary'),
        parameters: z.object({
          role: z.string().optional().describe('Role title'),
          location: z.string().optional().describe('Location'),
          yearsExperience: z.number().optional().describe('Years of experience'),
          currentSalary: z.number().optional().describe('Current salary if comfortable sharing'),
        }),
        execute: async ({ role, location, yearsExperience, currentSalary }) => {
          getLogger().info(
            { agent: ctx.agentId, rLen: role?.length, lLen: location?.length },
            'Pay'
          );
          return formatResearchSalary(role, location, yearsExperience, currentSalary);
        },
      }),
  },
  {
    id: 'rolePlayNegotiation',
    name: 'Role Play Negotiation',
    description: 'Practice salary negotiation',
    domain: 'career',
    tags: ['career', 'salary', 'negotiation', 'practice'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('rolePlayNegotiation'),
        parameters: z.object({
          scenario: z
            .enum(['initial-offer', 'counter-offer', 'multiple-offers', 'promotion', 'tips-only'])
            .describe('Negotiation scenario'),
          theirOffer: z.number().optional().describe('The offer they received'),
          theirTarget: z.number().optional().describe('Their target number'),
        }),
        execute: async ({ scenario, theirOffer, theirTarget }) => {
          getLogger().info({ agentId: ctx.agentId, scenario }, 'Role playing negotiation');
          return formatRolePlayNegotiation(scenario, theirOffer, theirTarget);
        },
      }),
  },
  {
    id: 'createLearningPath',
    name: 'Create Learning Path',
    description: 'Create a skill development plan',
    domain: 'career',
    tags: ['career', 'learning', 'development', 'skills'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('createLearningPath'),
        parameters: z.object({
          skill: z.string().describe('Skill to develop'),
          currentLevel: z.enum(['beginner', 'intermediate', 'advanced']).describe('Current level'),
          timeAvailable: z
            .enum(['1-hour-week', '5-hours-week', '10-plus-hours'])
            .describe('Time available'),
          learningStyle: z.enum(['reading', 'video', 'hands-on', 'courses', 'mix']).optional(),
        }),
        execute: async ({ skill, currentLevel, timeAvailable, learningStyle }) => {
          getLogger().info({ agentId: ctx.agentId, sLen: skill.length, currentLevel }, 'Learning');
          return formatCreateLearningPath(skill, currentLevel, timeAvailable, learningStyle);
        },
      }),
  },
  {
    id: 'expandNetwork',
    name: 'Expand Network',
    description: 'Strategic networking guidance',
    domain: 'career',
    tags: ['career', 'networking', 'relationships', 'professional'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('expandNetwork'),
        parameters: z.object({
          goal: z
            .enum(['job-search', 'career-advice', 'industry-knowledge', 'general-expansion'])
            .describe('Networking goal'),
          currentNetworkSize: z.enum(['small', 'medium', 'large']).optional(),
          comfort: z.enum(['comfortable', 'uncomfortable', 'very-uncomfortable']).optional(),
        }),
        execute: async ({ goal, comfort }) => {
          getLogger().info({ agentId: ctx.agentId, goal, comfort }, 'Expanding network');
          return formatExpandNetwork(goal, comfort);
        },
      }),
  },
  {
    id: 'assessWorkBurnout',
    name: 'Assess Work Burnout',
    description: 'Check for signs of work-related burnout',
    domain: 'career',
    tags: ['career', 'burnout', 'wellness', 'assessment'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('assessBurnout'),
        parameters: z.object({
          symptoms: z
            .array(
              z.enum([
                'exhaustion',
                'cynicism',
                'inefficacy',
                'sleep_issues',
                'physical_symptoms',
                'dread',
                'isolation',
                'concentration',
              ])
            )
            .describe('Symptoms experienced'),
          duration: z
            .enum(['days', 'weeks', 'months'])
            .describe('How long symptoms have persisted'),
          workHours: z.number().optional().describe('Average hours worked per week'),
        }),
        execute: async ({ symptoms, duration, workHours }) => {
          getLogger().info({ agentId: ctx.agentId, symptoms, duration }, 'Assessing burnout');
          return formatAssessBurnout(symptoms, duration, workHours);
        },
      }),
  },
  {
    id: 'setWorkBoundary',
    name: 'Set Work Boundary',
    description: 'Establish healthy work-life boundaries',
    domain: 'career',
    tags: ['career', 'boundaries', 'work-life', 'balance'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('setWorkBoundary'),
        parameters: z.object({
          boundaryArea: z
            .enum(['hours', 'availability', 'workload', 'meetings', 'communication', 'emotional'])
            .describe('What area to address'),
          currentSituation: z.string().optional().describe('Current situation'),
          fear: z.string().optional().describe('What they fear about setting this boundary'),
        }),
        execute: async ({ boundaryArea, currentSituation, fear }) => {
          getLogger().info({ agentId: ctx.agentId, boundaryArea }, 'Setting work boundary');
          return formatSetWorkBoundary(boundaryArea, currentSituation, fear);
        },
      }),
  },
  {
    id: 'planCareerTransition',
    name: 'Plan Career Transition',
    description: 'Navigate career changes and pivots',
    domain: 'career',
    tags: ['career', 'transition', 'pivot', 'change'],
    create: (ctx: ToolContext): Tool =>
      defineTool({
        description: getToolDescription('planCareerTransition'),
        parameters: z.object({
          transitionType: z
            .enum([
              'new-industry',
              'new-function',
              'entrepreneurship',
              'return-to-workforce',
              'downshift',
              'upshift',
            ])
            .describe('Type of transition'),
          currentState: z.string().optional().describe('Current situation'),
          targetState: z.string().optional().describe('Where they want to go'),
          timeline: z.enum(['asap', '6-months', '1-year', '2-plus-years']).optional(),
        }),
        execute: async ({ transitionType, currentState, targetState, timeline }) => {
          getLogger().info(
            { agentId: ctx.agentId, transitionType, timeline },
            'Planning career transition'
          );
          return formatPlanCareerTransition(transitionType, currentState, targetState, timeline);
        },
      }),
  },
];

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'career',
  careerTools
);

export default getToolDefinitions;
