/**
 * Health & Physical Wellness Domain Tools
 *
 * Tools for supporting physical health, exercise, nutrition, sleep, and energy.
 * This domain addresses the foundational importance of physical wellness.
 *
 * IMPORTANT: These tools do NOT provide medical advice. They support
 * healthy behaviors and encourage professional consultation when appropriate.
 *
 * DOMAIN: health
 * TOOLS:
 *   Exercise: logExercise, suggestWorkout, trackFitnessGoal
 *   Nutrition: coachOnNutrition, planMeals, trackHydration
 *   Sleep: analyzeSleepPattern, suggestSleepHygiene, trackSleepGoal
 *   Health Tracking: logSymptom, prepareForDoctorVisit, remindPreventiveCare
 *   Energy: assessEnergyLevel, suggestEnergyBoost
 */

import { llm } from '@livekit/agents';
import { lengthsOf } from '../../../utils/reply-for-log.js';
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
import { formatEnergyAssessmentResponse, formatEnergyBoostResponse } from './energy-builders.js';
import {
  formatFitnessGoalResponse,
  formatHydrationResponse,
  formatLogExerciseResponse,
  formatNutritionCoachingResponse,
  formatWorkoutSuggestionsResponse,
} from './exercise-and-nutrition-builders.js';
import {
  analyzeSleepPatternParameters,
  assessEnergyLevelParameters,
  coachOnNutritionParameters,
  logExerciseParameters,
  logSymptomParameters,
  prepareForDoctorVisitParameters,
  remindPreventiveCareParameters,
  suggestEnergyBoostParameters,
  suggestSleepHygieneParameters,
  suggestWorkoutParameters,
  trackFitnessGoalParameters,
  trackHydrationParameters,
} from './health-schemas.js';
import {
  formatDoctorVisitPrepResponse,
  formatPreventiveCareResponse,
  formatSleepHygieneResponse,
  formatSleepPatternResponse,
  formatSymptomLogResponse,
} from './sleep-and-clinical-builders.js';

// ============================================================================
// EXERCISE TOOLS
// ============================================================================

const logExerciseDef: ToolDefinition = {
  id: 'logExercise',
  name: 'Log Exercise',
  description: 'Record and celebrate physical activity',
  domain: 'health',
  tags: ['health', 'fitness', 'exercise', 'tracking'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('logExercise'),
      parameters: logExerciseParameters,
      execute: async (
        { activityType, activityName, durationMinutes, intensity, howTheyFeel, notes },
        { ctx: toolCtx }
      ) => {
        const tracker = isLifeCoachAnalyticsEnabled()
          ? trackToolUsage('logExercise', 'health', { agentId: ctx.agentId })
          : null;

        try {
          getLogger().info(
            { agentId: ctx.agentId, activityType, durationMinutes },
            'Logging exercise'
          );

          persistTrackedItem(toolCtx as ToolCtxWithUserData, {
            domain: 'health',
            itemType: 'exercise_log',
            item: {
              activityType,
              activityName,
              durationMinutes,
              intensity,
              howTheyFeel,
              notes,
            },
            importance: durationMinutes && durationMinutes > 30 ? 'medium' : 'low',
          });

          const response = formatLogExerciseResponse({
            activityType,
            activityName,
            durationMinutes,
            intensity,
            howTheyFeel,
            notes,
          });
          tracker?.success({ activityType, durationMinutes });
          return response;
        } catch (error) {
          tracker?.error(error instanceof Error ? error : String(error));
          throw error;
        }
      },
    });
  },
};

const suggestWorkoutDef: ToolDefinition = {
  id: 'suggestWorkout',
  name: 'Suggest Workout',
  description: 'Recommend a workout based on goals and energy level',
  domain: 'health',
  tags: ['health', 'fitness', 'workout', 'suggestions'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('suggestWorkout'),
      parameters: suggestWorkoutParameters,
      execute: async ({ energyLevel, availableMinutes, goal }) => {
        getLogger().info({ agentId: ctx.agentId, energyLevel, goal }, 'Suggesting workout');
        return formatWorkoutSuggestionsResponse({ energyLevel, availableMinutes, goal });
      },
    });
  },
};

const trackFitnessGoalDef: ToolDefinition = {
  id: 'trackFitnessGoal',
  name: 'Track Fitness Goal',
  description: 'Set and track fitness goals',
  domain: 'health',
  tags: ['health', 'fitness', 'goals', 'tracking'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('trackFitnessGoal'),
      parameters: trackFitnessGoalParameters,
      execute: async ({ action, goalType, goalDescription, currentProgress }, { ctx: toolCtx }) => {
        getLogger().info({ agentId: ctx.agentId, action, goalType }, 'Tracking fitness goal');

        if (action === 'set' && goalDescription) {
          persistTrackedItem(toolCtx as ToolCtxWithUserData, {
            domain: 'health',
            itemType: 'fitness_goal',
            item: { goalType, goalDescription, action: 'set', status: 'active' },
            importance: 'medium',
          });
        } else if (action === 'celebrate') {
          persistKeyMoment(toolCtx as ToolCtxWithUserData, {
            domain: 'health',
            type: 'milestone',
            summary: `Achieved fitness goal: ${goalDescription || goalType || 'fitness goal'}`,
            emotionalWeight: 'heavy',
            topics: ['health', 'fitness', 'achievement'],
          });
        }

        return formatFitnessGoalResponse({ action, goalDescription, currentProgress });
      },
    });
  },
};

// ============================================================================
// NUTRITION TOOLS
// ============================================================================

const coachOnNutritionDef: ToolDefinition = {
  id: 'coachOnNutrition',
  name: 'Coach On Nutrition',
  description: 'Provide general nutrition guidance and mindful eating support',
  domain: 'health',
  tags: ['health', 'nutrition', 'eating', 'coaching'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('coachOnNutrition'),
      parameters: coachOnNutritionParameters,
      execute: async ({ topic, specificQuestion }) => {
        getLogger().info({ agentId: ctx.agentId, topic }, 'Coaching on nutrition');
        return formatNutritionCoachingResponse(topic, specificQuestion);
      },
    });
  },
};

const trackHydrationDef: ToolDefinition = {
  id: 'trackHydration',
  name: 'Track Hydration',
  description: 'Log and track water intake',
  domain: 'health',
  tags: ['health', 'hydration', 'water', 'tracking'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('trackHydration'),
      parameters: trackHydrationParameters,
      execute: async ({ action, amount }) => {
        getLogger().info({ agentId: ctx.agentId, action, amount }, 'Tracking hydration');
        return formatHydrationResponse(action, amount);
      },
    });
  },
};

// ============================================================================
// SLEEP TOOLS
// ============================================================================

const analyzeSleepPatternDef: ToolDefinition = {
  id: 'analyzeSleepPattern',
  name: 'Analyze Sleep Pattern',
  description: 'Review and discuss sleep patterns and quality',
  domain: 'health',
  tags: ['health', 'sleep', 'analysis', 'patterns'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('analyzeSleepPattern'),
      parameters: analyzeSleepPatternParameters,
      execute: async ({ averageHours, sleepQuality, mainConcern }) => {
        getLogger().info(
          { agentId: ctx.agentId, mainConcern, averageHours },
          'Analyzing sleep pattern'
        );
        return formatSleepPatternResponse({ averageHours, sleepQuality, mainConcern });
      },
    });
  },
};

const suggestSleepHygieneDef: ToolDefinition = {
  id: 'suggestSleepHygiene',
  name: 'Suggest Sleep Hygiene',
  description: 'Recommend sleep improvement strategies',
  domain: 'health',
  tags: ['health', 'sleep', 'hygiene', 'tips'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('suggestSleepHygiene'),
      parameters: suggestSleepHygieneParameters,
      execute: async ({ focus }) => {
        getLogger().info({ agentId: ctx.agentId, focus }, 'Suggesting sleep hygiene');
        return formatSleepHygieneResponse(focus);
      },
    });
  },
};

// ============================================================================
// HEALTH TRACKING TOOLS
// ============================================================================

const logSymptomDef: ToolDefinition = {
  id: 'logSymptom',
  name: 'Log Symptom',
  description: 'Track symptoms for health awareness',
  domain: 'health',
  tags: ['health', 'symptoms', 'tracking', 'awareness'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('logSymptom'),
      parameters: logSymptomParameters,
      execute: async ({ symptom, severity, location, duration, possibleTriggers, notes }) => {
        getLogger().info(
          { agentId: ctx.agentId, ...lengthsOf({ symptom }), severity },
          'Logging symptom'
        );
        return formatSymptomLogResponse({
          symptom,
          severity,
          location,
          duration,
          possibleTriggers,
          notes,
        });
      },
    });
  },
};

const prepareForDoctorVisitDef: ToolDefinition = {
  id: 'prepareForDoctorVisit',
  name: 'Prepare For Doctor Visit',
  description: 'Prepare questions and information for doctor appointments',
  domain: 'health',
  tags: ['health', 'doctor', 'preparation', 'appointments'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('prepareForDoctorVisit'),
      parameters: prepareForDoctorVisitParameters,
      execute: async ({ visitType, mainConcern }) => {
        getLogger().info({ agentId: ctx.agentId, visitType }, 'Preparing for doctor visit');
        return formatDoctorVisitPrepResponse(visitType, mainConcern);
      },
    });
  },
};

const remindPreventiveCareDef: ToolDefinition = {
  id: 'remindPreventiveCare',
  name: 'Remind Preventive Care',
  description: 'Remind about screenings, checkups, and vaccines',
  domain: 'health',
  tags: ['health', 'preventive', 'screenings', 'reminders'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('remindPreventiveCare'),
      parameters: remindPreventiveCareParameters,
      execute: async ({ ageRange, lastPhysical }) => {
        getLogger().info({ agentId: ctx.agentId, ageRange }, 'Reminding preventive care');
        return formatPreventiveCareResponse(ageRange, lastPhysical);
      },
    });
  },
};

// ============================================================================
// ENERGY TOOLS
// ============================================================================

const assessEnergyLevelDef: ToolDefinition = {
  id: 'assessEnergyLevel',
  name: 'Assess Energy Level',
  description: 'Track and understand energy patterns',
  domain: 'health',
  tags: ['health', 'energy', 'assessment', 'tracking'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('assessEnergyLevel'),
      parameters: assessEnergyLevelParameters,
      execute: async ({ currentLevel, timeOfDay, possibleFactors }) => {
        getLogger().info(
          { agentId: ctx.agentId, currentLevel, timeOfDay },
          'Assessing energy level'
        );
        return formatEnergyAssessmentResponse({ currentLevel, timeOfDay, possibleFactors });
      },
    });
  },
};

const suggestEnergyBoostDef: ToolDefinition = {
  id: 'suggestEnergyBoost',
  name: 'Suggest Energy Boost',
  description: 'Suggest ways to improve energy levels',
  domain: 'health',
  tags: ['health', 'energy', 'boost', 'suggestions'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: getToolDescription('suggestEnergyBoost'),
      parameters: suggestEnergyBoostParameters,
      execute: async ({ availableTime, setting }) => {
        getLogger().info(
          { agentId: ctx.agentId, availableTime, setting },
          'Suggesting energy boost'
        );
        return formatEnergyBoostResponse(availableTime);
      },
    });
  },
};

// ============================================================================
// DOMAIN TOOLS COLLECTION
// ============================================================================

const healthTools: ToolDefinition[] = [
  logExerciseDef,
  suggestWorkoutDef,
  trackFitnessGoalDef,
  coachOnNutritionDef,
  trackHydrationDef,
  analyzeSleepPatternDef,
  suggestSleepHygieneDef,
  logSymptomDef,
  prepareForDoctorVisitDef,
  remindPreventiveCareDef,
  assessEnergyLevelDef,
  suggestEnergyBoostDef,
];

// ============================================================================
// EXPORTS
// ============================================================================

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'health',
  healthTools
);

// Re-export medication tools from wellness domain
// These logically belong with health but live in wellness for backward compatibility
// See HEALTH-HOME-WELLNESS-AUDIT.md for full context
export {
  createMedicationTools,
  addMedication,
  logDose,
  updateMedication,
  discontinueMedication,
  getDueDoses,
  getUpcomingDoses,
  getMedsNeedingRefill,
  getUserMedications,
} from '../wellness/medications.js';

export default getToolDefinitions;
