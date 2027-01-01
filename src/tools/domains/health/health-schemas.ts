/**
 * Health Domain Tool Parameter Schemas
 *
 * Zod input schemas shared by the health domain tool definitions.
 *
 * @module tools/domains/health/health-schemas
 */

import { z } from 'zod';

export const logExerciseParameters = z.object({
  activityType: z
    .enum([
      'cardio',
      'strength',
      'flexibility',
      'sports',
      'walking',
      'dance',
      'swimming',
      'cycling',
      'yoga',
      'other',
    ])
    .describe('Type of physical activity'),
  activityName: z.string().optional().describe('Specific activity name'),
  durationMinutes: z.number().optional().describe('Duration in minutes'),
  intensity: z.enum(['light', 'moderate', 'vigorous']).optional(),
  howTheyFeel: z.string().optional().describe('How they feel after'),
  notes: z.string().optional(),
});

export const suggestWorkoutParameters = z.object({
  energyLevel: z.enum(['low', 'moderate', 'high']).describe('Current energy level'),
  availableMinutes: z.number().optional().describe('Time available for workout'),
  preference: z.enum(['cardio', 'strength', 'flexibility', 'mix', 'any']).optional(),
  goal: z
    .enum([
      'general-fitness',
      'weight-loss',
      'strength-building',
      'stress-relief',
      'energy-boost',
      'flexibility',
    ])
    .optional(),
  equipment: z.enum(['none', 'minimal', 'gym']).optional(),
});

export const trackFitnessGoalParameters = z.object({
  action: z.enum(['set', 'check', 'update', 'celebrate']).describe('What action to take'),
  goalType: z
    .enum([
      'exercise-frequency',
      'specific-activity',
      'strength',
      'endurance',
      'flexibility',
      'weight',
      'custom',
    ])
    .optional(),
  goalDescription: z.string().optional().describe('Description of the goal'),
  currentProgress: z.string().optional().describe('Current progress'),
});

export const coachOnNutritionParameters = z.object({
  topic: z
    .enum([
      'general-eating',
      'mindful-eating',
      'meal-timing',
      'hydration',
      'energy-foods',
      'sleep-foods',
      'emotional-eating',
    ])
    .describe('Nutrition topic to discuss'),
  specificQuestion: z.string().optional(),
});

export const trackHydrationParameters = z.object({
  action: z.enum(['log', 'check', 'remind', 'tips']).describe('What to do'),
  amount: z.number().optional().describe('Amount in ounces'),
});

export const analyzeSleepPatternParameters = z.object({
  averageHours: z.number().optional().describe('Average hours of sleep'),
  sleepQuality: z.enum(['poor', 'fair', 'good', 'excellent']).optional(),
  mainConcern: z
    .enum(['falling-asleep', 'staying-asleep', 'waking-early', 'not-rested', 'schedule', 'general'])
    .optional(),
  bedtime: z.string().optional().describe('Typical bedtime'),
  wakeTime: z.string().optional().describe('Typical wake time'),
});

export const suggestSleepHygieneParameters = z.object({
  focus: z.enum(['environment', 'routine', 'daytime', 'all']).describe('Area to focus on'),
  currentChallenges: z.array(z.string()).optional().describe('Current sleep challenges'),
});

export const logSymptomParameters = z.object({
  symptom: z.string().describe('The symptom being logged'),
  severity: z.enum(['mild', 'moderate', 'severe']).optional(),
  location: z.string().optional().describe('Where in the body'),
  duration: z.string().optional().describe('How long'),
  possibleTriggers: z.string().optional().describe('What might have caused it'),
  notes: z.string().optional(),
});

export const prepareForDoctorVisitParameters = z.object({
  visitType: z
    .enum(['annual-physical', 'specific-concern', 'follow-up', 'specialist', 'mental-health'])
    .describe('Type of appointment'),
  mainConcern: z.string().optional().describe('Main reason for visit'),
  symptomsToDiscuss: z.array(z.string()).optional(),
});

export const remindPreventiveCareParameters = z.object({
  ageRange: z.enum(['under-30', '30-39', '40-49', '50-plus']).describe('Age range'),
  lastPhysical: z.string().optional().describe('When was last annual physical'),
});

export const assessEnergyLevelParameters = z.object({
  currentLevel: z
    .enum(['depleted', 'low', 'moderate', 'good', 'high'])
    .describe('Current energy level'),
  timeOfDay: z.enum(['morning', 'midday', 'afternoon', 'evening']).optional(),
  possibleFactors: z.array(z.string()).optional().describe('What might be affecting energy'),
});

export const suggestEnergyBoostParameters = z.object({
  availableTime: z
    .enum(['1-minute', '5-minutes', '15-minutes', '30-plus'])
    .describe('Time available'),
  setting: z.enum(['home', 'work', 'outside', 'anywhere']).optional(),
});
