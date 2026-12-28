/**
 * Habit Coaching Tools - LLM Tool Definitions
 *
 * Declarative tool schemas live here; domain execution logic lives in sibling
 * handler modules (`core-habit-handlers`, `behavior-change-handlers`,
 * `challenge-audit-handlers`).
 *
 * @module habit-coaching/tools
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { callerIdFor } from '../../services/identity/call-caller-id.js';
import { getProductivityStore } from '../../services/stores/productivity-store.js';
import { getToolDescription } from '../utils/tool-descriptions.js';
import {
  handleAssessCircleOfInfluence,
  handleConductHabitAudit,
  handleProcessSetback,
  handleSetupAccountability,
} from './accountability-audit-handlers.js';
import {
  handleAssessFourTendencies,
  handleBreakBadHabit,
  handleCreateIdentityShift,
  handleCreateTemptationBundle,
  handleDesignEnvironment,
} from './behavior-change-handlers.js';
import {
  handleGetHabitBundle,
  handleGetTodaysChallengeAction,
  handleLogChallengeDay,
  handleStart30DayChallenge,
} from './challenge-audit-handlers.js';
import {
  handleGetMotivation,
  handleLogMoodEnergy,
  handleSupportLifeTransition,
  handleTroubleshootHabit,
} from './coaching-support-handlers.js';
import {
  handleAssessLifeDomains,
  handleCreateEnhancedHabit,
  handleCreateHabitStack,
  handleLogHabitCompletion,
  handleRecommendHabits,
} from './core-habit-handlers.js';
import {
  handleGetEncouragement,
  handleSetLifeStage,
  handleWeeklyReflection,
} from './reflection-encouragement-handlers.js';
import { getUserCoachData } from './storage.js';

const LIFE_STAGE_ENUM = z.enum([
  'student',
  'early_career',
  'new_parent',
  'mid_career',
  'empty_nester',
  'pre_retirement',
  'retirement',
  'transition',
]);

const LIFE_DOMAIN_ENUM = z.enum([
  'health',
  'mind',
  'relationships',
  'career',
  'learning',
  'finance',
  'home',
  'selfCare',
]);

function habitCallerId(ctx: { userData?: unknown; session?: unknown } | undefined): string {
  const userData = ctx?.userData as { userId?: unknown } | undefined;
  const session = [ctx?.session, userData].find((v) => v && typeof v === 'object') ?? null;
  return callerIdFor(userData?.userId, session);
}

function createCoreHabitTools() {
  return {
    assessLifeDomains: llm.tool({
      description: getToolDescription('assessLifeDomains'),
      parameters: z.object({
        lifeStage: LIFE_STAGE_ENUM.optional().describe("User's current life stage"),
        domainScores: z
          .record(z.string(), z.number().min(0).max(10))
          .optional()
          .describe('Satisfaction scores (0-10) for each domain discussed'),
        notes: z.string().optional().describe('Key observations from the conversation'),
      }),
      execute: async (params, { ctx }) => handleAssessLifeDomains(habitCallerId(ctx), params),
    }),
    recommendHabits: llm.tool({
      description: getToolDescription('recommendHabits'),
      parameters: z.object({
        domain: LIFE_DOMAIN_ENUM.describe('Life domain to get recommendations for'),
        goal: z.string().optional().describe('Specific goal within the domain'),
        difficulty: z
          .enum(['beginner', 'intermediate', 'advanced'])
          .optional()
          .describe("User's experience level"),
      }),
      execute: async (params, { ctx }) => handleRecommendHabits(habitCallerId(ctx), params),
    }),

    createEnhancedHabit: llm.tool({
      description: getToolDescription('createEnhancedHabit'),
      parameters: z.object({
        templateId: z.string().optional().describe('ID of habit template to use'),
        name: z.string().describe('Name of the habit'),
        domain: LIFE_DOMAIN_ENUM.describe('Life domain'),
        tinyVersion: z.string().describe('The smallest possible version (2 min or less)'),
        cue: z.string().describe('When/where this habit happens'),
        celebration: z.string().describe('How to celebrate after (tiny celebration)'),
        frequency: z.enum(['daily', 'weekly', 'monthly', 'custom']).optional(),
      }),
      execute: async (params, { ctx }) => handleCreateEnhancedHabit(habitCallerId(ctx), params),
    }),
    logHabitCompletion: llm.tool({
      description: getToolDescription('logHabitCompletion'),
      parameters: z.object({
        habitId: z.string().describe('ID of the habit'),
        completed: z.boolean().describe('Whether habit was completed'),
        notes: z.string().optional().describe('Any notes about the completion'),
        feelingAfter: z.enum(['great', 'good', 'neutral', 'struggled']).optional(),
      }),
      execute: async (params, { ctx }) => handleLogHabitCompletion(habitCallerId(ctx), params),
    }),
    createHabitStack: llm.tool({
      description: getToolDescription('createHabitStack'),
      parameters: z.object({
        name: z.string().describe('Name for this habit stack'),
        anchorHabit: z.string().describe('Existing habit or action to build on'),
        newHabits: z.array(z.string()).describe('New habits to stack (in order)'),
        timeOfDay: z.enum(['morning', 'afternoon', 'evening', 'anytime']),
      }),
      execute: async (params, { ctx }) => handleCreateHabitStack(habitCallerId(ctx), params),
    }),

    weeklyReflection: llm.tool({
      description: getToolDescription('weeklyReflection'),
      parameters: z.object({
        wins: z.array(z.string()).describe('What went well this week'),
        challenges: z.array(z.string()).describe('What was difficult'),
        insights: z.array(z.string()).describe('What user learned'),
        adjustments: z.array(z.string()).optional().describe('Changes to make next week'),
      }),
      execute: async (params, { ctx }) => handleWeeklyReflection(habitCallerId(ctx), params),
    }),

    getEncouragement: llm.tool({
      description: getToolDescription('getEncouragement'),
      parameters: z.object({
        situation: z
          .enum(['struggling', 'doing_well', 'broke_streak', 'milestone', 'starting_fresh'])
          .describe("User's current situation"),
      }),
      execute: async ({ situation }, { ctx }) =>
        handleGetEncouragement(habitCallerId(ctx), situation),
    }),

    setLifeStage: llm.tool({
      description: getToolDescription('setLifeStage'),
      parameters: z.object({
        stage: LIFE_STAGE_ENUM.describe("User's current life stage"),
      }),
      execute: async ({ stage }, { ctx }) => handleSetLifeStage(habitCallerId(ctx), stage),
    }),
  };
}

function createBehaviorChangeTools() {
  return {
    assessFourTendencies: llm.tool({
      description: getToolDescription('assessFourTendencies'),
      parameters: z.object({
        tendency: z
          .enum(['upholder', 'questioner', 'obliger', 'rebel'])
          .describe("User's identified tendency based on conversation"),
        evidence: z.string().optional().describe('What in the conversation revealed this tendency'),
      }),
      execute: async (params, { ctx }) =>
        handleAssessFourTendencies(habitCallerId(ctx), getProductivityStore(), params),
    }),

    createIdentityShift: llm.tool({
      description: getToolDescription('createIdentityShift'),
      parameters: z.object({
        currentBelief: z
          .string()
          .describe('User\'s current identity belief (e.g., "I\'m not a morning person")'),
        desiredIdentity: z
          .string()
          .describe('New identity to adopt (e.g., "I am someone who honors my mornings")'),
        domain: LIFE_DOMAIN_ENUM.describe('Life domain this identity relates to'),
        smallProofs: z
          .array(z.string())
          .describe('Tiny actions that prove this new identity (even once counts)'),
      }),
      execute: async (params, { ctx }) =>
        handleCreateIdentityShift(habitCallerId(ctx), getProductivityStore(), params),
    }),
    breakBadHabit: llm.tool({
      description: getToolDescription('breakBadHabit'),
      parameters: z.object({
        badHabit: z.string().describe('The bad habit to break'),
        currentCue: z
          .string()
          .describe('What triggers this habit (stress, boredom, specific time, etc.)'),
        actualReward: z
          .string()
          .describe(
            'The REAL reward they get (not the surface behavior) - e.g., stress relief, connection, stimulation'
          ),
        replacementRoutine: z
          .string()
          .describe('New healthy routine that provides the same reward'),
        frictionStrategies: z
          .array(z.string())
          .optional()
          .describe('Ways to add friction to the bad habit'),
      }),
      execute: async (params, { ctx }) =>
        handleBreakBadHabit(habitCallerId(ctx), getProductivityStore(), params),
    }),
    designEnvironment: llm.tool({
      description: getToolDescription('designEnvironment'),
      parameters: z.object({
        habit: z.string().describe('The habit to support'),
        habitType: z
          .enum(['build', 'break'])
          .describe('Whether building a good habit or breaking a bad one'),
        currentEnvironment: z.string().describe('Current environment/setup'),
        suggestedChanges: z.array(z.string()).describe('Environmental changes to make'),
      }),
      execute: async (params, { ctx }) =>
        handleDesignEnvironment(habitCallerId(ctx), getProductivityStore(), params),
    }),

    createTemptationBundle: llm.tool({
      description: getToolDescription('createTemptationBundle'),
      parameters: z.object({
        needToDo: z.string().describe('The habit or task user needs to do but struggles with'),
        wantToDo: z.string().describe('The pleasurable activity user enjoys'),
        bundleRule: z.string().describe('The rule linking them (e.g., "Only X while doing Y")'),
      }),
      execute: async (params, { ctx }) =>
        handleCreateTemptationBundle(habitCallerId(ctx), getProductivityStore(), params),
    }),

    processSetback: llm.tool({
      description: getToolDescription('processSetback'),
      parameters: z.object({
        habit: z.string().describe('The habit they struggled with'),
        whatHappened: z.string().describe('What triggered the setback'),
        currentFeeling: z
          .enum(['ashamed', 'frustrated', 'disappointed', 'hopeless', 'angry'])
          .describe('How user is feeling'),
        lessonsLearned: z.string().optional().describe('What user can learn from this'),
      }),
      execute: async (params, { ctx }) =>
        handleProcessSetback(habitCallerId(ctx), getProductivityStore(), params),
    }),

    assessCircleOfInfluence: llm.tool({
      description: getToolDescription('assessCircleOfInfluence'),
      parameters: z.object({
        concern: z.string().describe('What the user is worried or stressed about'),
        influenceAspects: z
          .array(z.string())
          .describe("Aspects within user's control or influence"),
        outsideControl: z.array(z.string()).describe("Aspects outside user's control"),
        actionableSteps: z.array(z.string()).describe('Specific actions user CAN take'),
      }),
      execute: async (params, { ctx }) => handleAssessCircleOfInfluence(habitCallerId(ctx), params),
    }),

    setupAccountability: llm.tool({
      description: getToolDescription('setupAccountability'),
      parameters: z.object({
        habit: z.string().describe('The habit to be accountable for'),
        accountabilityType: z
          .enum(['partner', 'group', 'public', 'coach', 'app'])
          .describe('Type of accountability system'),
        partnerName: z.string().optional().describe('Name of accountability partner if applicable'),
        checkInSchedule: z.string().describe('How often to check in (daily, weekly, etc.)'),
        consequences: z.string().optional().describe('Stakes or consequences if applicable'),
      }),
      execute: async (params, { ctx }) =>
        handleSetupAccountability(habitCallerId(ctx), getProductivityStore(), params),
    }),
  };
}

function createChallengeTools(defaultChallengeStartDate: () => string) {
  return {
    conductHabitAudit: llm.tool({
      description: getToolDescription('conductHabitAudit'),
      parameters: z.object({
        currentHabits: z
          .array(
            z.object({
              name: z.string(),
              category: z.enum(['good', 'bad', 'neutral']),
              frequency: z.string(),
              impact: z.enum(['high', 'medium', 'low']),
            })
          )
          .describe("List of user's current habits"),
        morningRoutine: z.string().optional().describe('Current morning routine'),
        eveningRoutine: z.string().optional().describe('Current evening routine'),
      }),
      execute: async (params, { ctx }) =>
        handleConductHabitAudit(habitCallerId(ctx), getProductivityStore(), params),
    }),

    start30DayChallenge: llm.tool({
      description: getToolDescription('start30DayChallenge'),
      parameters: z.object({
        challengeType: z
          .enum([
            'morning_person',
            'fitness_starter',
            'mindfulness',
            'financial_reset',
            'digital_detox',
            'sleep_optimization',
            'hydration',
            'gratitude',
            'declutter',
            'connection',
          ])
          .describe('Type of 30-day challenge'),
        startDate: z.string().optional().describe('When to start (defaults to tomorrow)'),
        intensity: z
          .enum(['gentle', 'moderate', 'intensive'])
          .optional()
          .describe('How aggressive the challenge should be'),
      }),
      execute: async (params, { ctx }) =>
        handleStart30DayChallenge(habitCallerId(ctx), getProductivityStore(), {
          ...params,
          startDate: params.startDate || defaultChallengeStartDate(),
        }),
    }),

    getTodaysChallengeAction: llm.tool({
      description: getToolDescription('getTodaysChallengeAction'),
      parameters: z.object({
        challengeId: z
          .string()
          .optional()
          .describe('Specific challenge ID (uses active if not provided)'),
      }),
      execute: async ({ challengeId }, { ctx }) =>
        handleGetTodaysChallengeAction(habitCallerId(ctx), getProductivityStore(), challengeId),
    }),

    logChallengeDay: llm.tool({
      description: getToolDescription('logChallengeDay'),
      parameters: z.object({
        completed: z.boolean().describe('Whether the challenge action was completed'),
        notes: z.string().optional().describe('How it went, observations'),
        difficulty: z.enum(['easy', 'moderate', 'hard', 'struggled']).optional(),
      }),
      execute: async (params, { ctx }) =>
        handleLogChallengeDay(habitCallerId(ctx), getProductivityStore(), params),
    }),

    getHabitBundle: llm.tool({
      description: getToolDescription('getHabitBundle'),
      parameters: z.object({
        bundleType: z
          .enum([
            'morning_person',
            'evening_wind_down',
            'fitness_beginner',
            'stress_relief',
            'productivity_boost',
            'mindfulness_starter',
            'financial_wellness',
            'better_sleep',
            'energy_boost',
            'relationship_nurturing',
          ])
          .describe('Type of habit bundle'),
        currentWakeTime: z.string().optional().describe('Current wake time for morning bundles'),
        availableMinutes: z.number().optional().describe('Minutes available for the bundle'),
      }),
      execute: async (params, { ctx }) => handleGetHabitBundle(habitCallerId(ctx), params),
    }),
  };
}

function createSupportTools() {
  return {
    troubleshootHabit: llm.tool({
      description: getToolDescription('troubleshootHabit'),
      parameters: z.object({
        habit: z.string().describe("The habit that isn't working"),
        attempts: z.number().optional().describe("How many times they've tried"),
        failurePoint: z
          .enum(['never_start', 'start_then_stop', 'inconsistent', 'hate_it', 'forget'])
          .describe('Where the habit breaks down'),
        currentCue: z.string().optional().describe('What triggers (or should trigger) the habit'),
        currentReward: z.string().optional().describe('What reward exists (if any)'),
        timeOfDay: z.string().optional().describe('When they try to do the habit'),
      }),
      execute: async (params, { ctx }) => handleTroubleshootHabit(habitCallerId(ctx), params),
    }),

    logMoodEnergy: llm.tool({
      description: getToolDescription('logMoodEnergy'),
      parameters: z.object({
        mood: z.enum(['great', 'good', 'okay', 'low', 'struggling']).describe('Current mood'),
        energy: z.enum(['high', 'moderate', 'low', 'depleted']).describe('Current energy level'),
        timeOfDay: z
          .enum(['morning', 'midday', 'afternoon', 'evening', 'night'])
          .describe('Time of day'),
        habitsCompletedToday: z
          .array(z.string())
          .optional()
          .describe('Which habits were done today'),
        notes: z.string().optional().describe('Any context (sleep, stress, events)'),
      }),
      execute: async (params, { ctx }) =>
        handleLogMoodEnergy(habitCallerId(ctx), getProductivityStore(), params),
    }),

    supportLifeTransition: llm.tool({
      description: getToolDescription('supportLifeTransition'),
      parameters: z.object({
        transition: z
          .enum([
            'new_job',
            'job_loss',
            'new_baby',
            'new_relationship',
            'breakup',
            'moving',
            'empty_nest',
            'retirement',
            'health_diagnosis',
            'loss_grief',
            'graduation',
            'promotion',
          ])
          .describe('Type of life transition'),
        currentHabitStatus: z
          .enum(['maintaining', 'struggling', 'abandoned'])
          .describe('How their habits are doing during this transition'),
        biggestChallenge: z.string().optional().describe("Main challenge they're facing"),
      }),
      execute: async (params, { ctx }) => handleSupportLifeTransition(habitCallerId(ctx), params),
    }),

    getMotivation: llm.tool({
      description: getToolDescription('getMotivation'),
      parameters: z.object({
        motivationType: z
          .enum([
            'science_fact',
            'success_story',
            'pep_talk',
            'reframe',
            'why_reminder',
            'future_self',
          ])
          .describe('Type of motivation needed'),
        context: z.string().optional().describe('What they need motivation for'),
        currentStruggle: z.string().optional().describe("What's making it hard"),
      }),
      execute: async (params, { ctx }) => handleGetMotivation(habitCallerId(ctx), params),
    }),
  };
}

/**
 * Create habit coaching tools
 * @returns Object containing all habit coaching LLM tools
 */
export function createHabitCoachingTools() {
  const defaultChallengeStartDate = () =>
    new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  return {
    ...createCoreHabitTools(),
    ...createBehaviorChangeTools(),
    ...createChallengeTools(defaultChallengeStartDate),
    ...createSupportTools(),
  };
}

export { getUserCoachData };
export default createHabitCoachingTools;
