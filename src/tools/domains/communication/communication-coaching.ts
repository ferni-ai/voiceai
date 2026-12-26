/**
 * Communication Coaching Tools
 *
 * Tools to help users with communication challenges:
 * - Draft difficult messages with proper frameworks
 * - Practice conversations with role-play scenarios
 * - Get feedback on existing communications
 * - Navigate workplace relationships
 * - Build assertive communication skills
 *
 * NOTE: For new code, use `tools/domains/communication/index.ts` instead.
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import {
  handleAnalyzeCommPattern,
  handleAnalyzeIncomingMessage,
  handleBuildAssertiveResponse,
  handleCheckTone,
  handlePlanFollowUp,
  handleTransformTone,
} from './coaching/analysis-and-tone-handlers.js';
import {
  handleDraftDifficultMessage,
  handlePlanCommunicationStrategy,
  handlePracticeConversation,
  handleReviewMessage,
} from './coaching/draft-and-strategy-handlers.js';

// ============================================================================
// TOOL DEFINITIONS
// ============================================================================

export function createCommunicationCoachingTools() {
  return {
    draftDifficultMessage: llm.tool({
      description: getToolDescription('draftDifficultMessage'),
      parameters: z.object({
        conversationType: z
          .enum([
            'asking_for_raise',
            'asking_for_promotion',
            'giving_feedback',
            'receiving_feedback',
            'declining_request',
            'setting_boundary',
            'following_up',
            'delivering_bad_news',
            'resolving_conflict',
            'negotiating_deadline',
            'addressing_issue',
            'building_relationship',
            'other',
          ])
          .describe('Type of difficult conversation'),
        recipient: z.string().describe('Who this message is for (name and role)'),
        context: z.string().describe('Background situation - what led to this?'),
        keyPoints: z.string().describe('Main things you want to communicate'),
        desiredOutcome: z.string().describe('What outcome are you hoping for?'),
        format: z
          .enum(['email', 'text', 'slack', 'talking_points', 'script'])
          .default('email')
          .describe('Format of the message'),
        tone: z
          .enum(['formal', 'professional', 'friendly', 'direct', 'diplomatic', 'warm'])
          .default('professional')
          .describe('Desired tone'),
      }),
      execute: async (params) => handleDraftDifficultMessage(params),
    }),

    practiceConversation: llm.tool({
      description: getToolDescription('practiceConversation'),
      parameters: z.object({
        scenario: z.string().describe('What conversation are we practicing?'),
        otherPerson: z.string().describe("Who is Alex playing? (name, role, what they're like)"),
        userGoal: z.string().describe('What does the user want to achieve?'),
        anticipatedChallenges: z
          .string()
          .optional()
          .describe('What objections or pushback to expect'),
      }),
      execute: async (params) => handlePracticeConversation(params),
    }),

    reviewMessage: llm.tool({
      description: getToolDescription('reviewMessage'),
      parameters: z.object({
        message: z.string().describe('The draft message to review'),
        context: z.string().describe('Background: who is this to, what is the situation'),
        concern: z.string().optional().describe('Specific concern or question about the message'),
      }),
      execute: async (params) => handleReviewMessage(params),
    }),

    planCommunicationStrategy: llm.tool({
      description: getToolDescription('planCommunicationStrategy'),
      parameters: z.object({
        situation: z.string().describe('What is the overall situation?'),
        stakeholders: z.string().describe('Who are the key people involved?'),
        goal: z.string().describe('What is the ultimate outcome you want?'),
        constraints: z
          .string()
          .optional()
          .describe('Any timing, political, or relationship constraints?'),
        timeline: z.string().optional().describe('When does this need to happen?'),
      }),
      execute: async (params) => handlePlanCommunicationStrategy(params),
    }),

    checkTone: llm.tool({
      description: getToolDescription('checkTone'),
      parameters: z.object({
        message: z.string().describe('The message to check'),
        intendedTone: z.string().describe('What tone are you going for?'),
      }),
      execute: async (params) => handleCheckTone(params),
    }),

    transformTone: llm.tool({
      description: getToolDescription('transformTone'),
      parameters: z.object({
        message: z.string().describe('The original message'),
        currentTone: z.string().describe('How it currently reads'),
        targetTone: z
          .enum(['more_direct', 'softer', 'more_formal', 'more_casual', 'warmer', 'more_assertive'])
          .describe('How to transform it'),
      }),
      execute: async (params) => handleTransformTone(params),
    }),

    buildAssertiveResponse: llm.tool({
      description: getToolDescription('buildAssertiveResponse'),
      parameters: z.object({
        situation: z.string().describe('What is happening?'),
        currentResponse: z
          .string()
          .optional()
          .describe('How user is currently handling it (or planning to)'),
        whatUserWants: z.string().describe('What does user actually want/need?'),
        fear: z
          .string()
          .optional()
          .describe("What is user afraid will happen if they're assertive?"),
      }),
      execute: async (params) => handleBuildAssertiveResponse(params),
    }),

    planFollowUp: llm.tool({
      description: getToolDescription('planFollowUp'),
      parameters: z.object({
        originalRequest: z.string().describe('What was the original request/message about?'),
        recipient: z.string().describe('Who are you following up with?'),
        daysSinceOriginal: z.number().describe('How many days since original message?'),
        previousFollowUps: z.number().default(0).describe('How many times have you followed up?'),
        urgency: z
          .enum(['low', 'medium', 'high'])
          .default('medium')
          .describe('How urgent is this?'),
      }),
      execute: async (params) => handlePlanFollowUp(params),
    }),

    analyzeIncomingMessage: llm.tool({
      description: getToolDescription('analyzeIncomingMessage'),
      parameters: z.object({
        incomingMessage: z.string().describe('The message they received'),
        sender: z.string().describe('Who sent it (name, relationship, role)'),
        userContext: z.string().optional().describe("Any context about the user's situation"),
        userGoal: z
          .string()
          .optional()
          .describe('What outcome does user want from their response?'),
      }),
      execute: async (params) => handleAnalyzeIncomingMessage(params),
    }),

    analyzeCommPattern: llm.tool({
      description: getToolDescription('analyzeCommPattern'),
      parameters: z.object({
        sampleMessages: z
          .string()
          .describe('Examples of messages the user has sent (paste multiple)'),
        context: z
          .string()
          .describe(
            'What kind of communications are these? Work, personal, specific relationship?'
          ),
        challenge: z.string().describe('What communication challenge are they experiencing?'),
      }),
      execute: async (params) => handleAnalyzeCommPattern(params),
    }),
  };
}

export default createCommunicationCoachingTools;
