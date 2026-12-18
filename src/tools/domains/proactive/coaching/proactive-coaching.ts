/**
 * Proactive Coaching System
 *
 * Makes coaches REAL partners who:
 * - Notice when you haven't shown up
 * - Celebrate your milestones before you forget
 * - Spot patterns and offer help
 * - Check in during life transitions
 * - Know when to push and when to give space
 * TRIGGERS include (streak_at_risk is off under TEAM_BY_NEED):
 * - Life Coaching: loneliness_check_in, social_win_celebration, belonging_milestone
 * - Quiet Growth: rest_permission_needed, plateau_celebration, seasonal_transition
 * - Standard: silence_check_in, streak_at_risk, pattern_detected, mood_trend
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { toolCallerId } from '../../../registry/per-caller-tool.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import {
  handleCelebrateAchievement,
  handleCheckForProactiveOpportunities,
  handleCompleteFollowUp,
  handleGenerateProactiveMessage,
  handleGetPendingFollowUps,
  handleScheduleFollowUp,
} from './tool-handlers.js';

export type {
  ProactiveMessage,
  ProactiveTrigger,
  ProactiveTriggerType,
} from './proactive-types.js';
export { detectProactiveTriggers } from './trigger-detector.js';
export {
  generateBelongingMilestoneMessage,
  generateBoundaryCheckInMessage,
  generateConversationFollowUpMessage,
  generateFreshStartAnniversaryMessage,
  generateLifeTransitionCheckInMessage,
  generateLonelinessCheckInMessage,
  generateRebuildingMilestoneMessage,
  generateSocialWinCelebrationMessage,
  generateTransitionStageShiftMessage,
} from './life-coaching-messages.js';
export {
  generateEnoughForTodayMessage,
  generateGentlePaceCheckMessage,
  generatePlateauCelebrationMessage,
  generateRestPermissionMessage,
  generateSeasonalTransitionMessage,
} from './quiet-growth-messages.js';

// ============================================================================
// MAYA'S PROACTIVE COACHING TOOLS
// ============================================================================

export function createProactiveCoachingTools() {
  return {
    /**
     * Check for proactive coaching opportunities
     */
    checkForProactiveOpportunities: llm.tool({
      description: getToolDescription('checkForProactiveOpportunities'),
      parameters: z.object({}),
      execute: async (_, { ctx }) => {
        const userId = toolCallerId({ ctx });
        return handleCheckForProactiveOpportunities(userId, new Date());
      },
    }),

    /**
     * Generate personalized proactive message
     */
    generateProactiveMessage: llm.tool({
      description: getToolDescription('generateProactiveMessage'),
      parameters: z.object({
        triggerType: z
          .enum([
            'silence_check_in',
            'streak_at_risk',
            'streak_milestone',
            'challenge_reminder',
            'challenge_milestone',
            'pattern_detected',
            'mood_trend',
            'level_up_ready',
            'life_transition_check',
            'celebration_due',
            'encouragement_needed',
            'accountability_reminder',
            'weekly_reflection_due',
            'habit_anniversary',
            'comeback_opportunity',
          ])
          .describe('Type of proactive trigger'),
        context: z.string().optional().describe('Additional context about the situation'),
      }),
      execute: async ({ triggerType, context }, { ctx }) => {
        const userId = toolCallerId({ ctx });
        return handleGenerateProactiveMessage(userId, triggerType, context);
      },
    }),

    /**
     * Schedule a follow-up check-in
     */
    scheduleFollowUp: llm.tool({
      description: getToolDescription('scheduleFollowUp'),
      parameters: z.object({
        reason: z.string().describe("Why we're following up"),
        timing: z
          .enum(['tomorrow', 'in_3_days', 'next_week', 'in_2_weeks', 'next_month'])
          .describe('When to follow up'),
        habitId: z.string().optional().describe('Related habit if applicable'),
        priority: z.enum(['low', 'medium', 'high']).optional(),
      }),
      execute: async ({ reason, timing, habitId, priority = 'medium' }, { ctx }) => {
        const userId = toolCallerId({ ctx });
        return handleScheduleFollowUp(userId, { reason, timing, habitId, priority }, new Date());
      },
    }),

    /**
     * Get pending follow-ups
     */
    getPendingFollowUps: llm.tool({
      description: getToolDescription('getPendingFollowUps'),
      parameters: z.object({}),
      execute: async (_, { ctx }) => {
        const userId = toolCallerId({ ctx });
        return handleGetPendingFollowUps(userId, new Date());
      },
    }),

    /**
     * Mark follow-up as complete
     */
    completeFollowUp: llm.tool({
      description: getToolDescription('completeFollowUp'),
      parameters: z.object({
        followUpId: z.string().describe('ID of the follow-up to complete'),
        outcome: z.string().optional().describe('What happened when you followed up'),
      }),
      execute: async ({ followUpId, outcome }, { ctx }) => {
        const userId = toolCallerId({ ctx });
        return handleCompleteFollowUp(userId, followUpId, outcome);
      },
    }),

    /**
     * Celebrate an achievement proactively
     */
    celebrateAchievement: llm.tool({
      description: getToolDescription('celebrateAchievement'),
      parameters: z.object({
        achievementType: z
          .enum([
            'streak_milestone',
            'challenge_complete',
            'level_up',
            'comeback',
            'first_habit',
            'consistency',
            'breakthrough',
            'life_win',
          ])
          .describe('Type of achievement'),
        details: z.string().describe('Specific details about the achievement'),
      }),
      execute: async ({ achievementType, details }, { ctx }) => {
        const userId = toolCallerId({ ctx });
        return handleCelebrateAchievement(userId, achievementType, details);
      },
    }),
  };
}

// ============================================================================
// EXPORTS
// ============================================================================

export default createProactiveCoachingTools;
