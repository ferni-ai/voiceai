/**
 * Communication Coaching — Tone, Assertiveness, Follow-Up & Analysis Tools.
 *
 * @module tools/domains/communication/coaching/tone-and-analysis-tools
 */

import { z } from 'zod';
import { getLogger } from '../../../../utils/safe-logger.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import type { LivekitToolFactory } from '../communication-coaching.js';
import {
  analyzeIncomingContent,
  analyzePatterns,
  generateResponseToMessage,
} from './message-analysis.js';
import {
  addressFear,
  detectTone,
  generateAssertiveScript,
  generateFollowUpStrategy,
  transformMessage,
} from './tone-and-scripts.js';

type CoachingTool = ReturnType<LivekitToolFactory>;

export interface ToneAndAnalysisTools extends Record<string, CoachingTool> {
  checkTone: CoachingTool;
  transformTone: CoachingTool;
  buildAssertiveResponse: CoachingTool;
  planFollowUp: CoachingTool;
  analyzeIncomingMessage: CoachingTool;
  analyzeCommPattern: CoachingTool;
}

function buildCheckTone(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('checkTone'),
    parameters: z.object({
      message: z.string().describe('The message to check'),
      intendedTone: z.string().describe('What tone are you going for?'),
    }),
    execute: async ({ message, intendedTone }) => {
      await Promise.resolve();
      const actualTone = detectTone(message);
      const match = actualTone.toLowerCase().includes(intendedTone.toLowerCase());
      return match
        ? `✅ Tone check passed! This reads as ${actualTone}, which matches your intent. Good to send.`
        : `⚠️ Heads up: You're going for "${intendedTone}" but this reads more "${actualTone}". Want me to suggest adjustments?`;
    },
  });
}

function buildTransformTone(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('transformTone'),
    parameters: z.object({
      message: z.string().describe('The original message'),
      currentTone: z.string().describe('How it currently reads'),
      targetTone: z
        .enum(['more_direct', 'softer', 'more_formal', 'more_casual', 'warmer', 'more_assertive'])
        .describe('How to transform it'),
    }),
    execute: async ({ message, currentTone, targetTone }) => {
      await Promise.resolve();
      const transformed = transformMessage(message, targetTone);
      let response = `✨ **Tone Transformation**\n\n**Original** (${currentTone}):\n"${message}"\n\n`;
      response += `**Transformed** (${targetTone}):\n"${transformed}"\n\nBetter? Want to adjust further?`;
      return response;
    },
  });
}

function buildAssertiveResponse(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('buildAssertiveResponse'),
    parameters: z.object({
      situation: z.string().describe('What is happening?'),
      currentResponse: z
        .string()
        .optional()
        .describe('How user is currently handling it (or planning to)'),
      whatUserWants: z.string().describe('What does user actually want/need?'),
      fear: z.string().optional().describe("What is user afraid will happen if they're assertive?"),
    }),
    execute: async ({ situation, currentResponse, whatUserWants, fear }) => {
      await Promise.resolve();
      let response = `💪 **Building Assertiveness**\n\n**Situation:** ${situation}\n**What you want:** ${whatUserWants}\n\n`;
      if (fear) {
        response += `**Your fear:** ${fear}\n**Reality check:** ${addressFear(fear)}\n\n`;
      }
      response += `**Assertive Response Framework:**\n\n`;
      response += `1. **Acknowledge** their perspective (shows you hear them)\n`;
      response += `2. **State** what you need (clear, not apologetic)\n`;
      response += `3. **Invite** a path forward (collaborative, not confrontational)\n\n`;
      const assertiveScript = generateAssertiveScript(situation, whatUserWants);
      response += `**Try saying:**\n"${assertiveScript}"\n\n`;
      if (currentResponse) {
        response += `**Comparison:**\nYour current approach: "${currentResponse}"\nMore assertive version: "${assertiveScript}"\n\n`;
      }
      response += `**Remember:** Being assertive isn't about being aggressive. It's about being clear. Clarity is kindness—to them AND to you.\n\n`;
      response += `Want to practice this, or adjust the wording?`;
      return response;
    },
  });
}

function buildPlanFollowUp(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('planFollowUp'),
    parameters: z.object({
      originalRequest: z.string().describe('What was the original request/message about?'),
      recipient: z.string().describe('Who are you following up with?'),
      daysSinceOriginal: z.number().describe('How many days since original message?'),
      previousFollowUps: z.number().default(0).describe('How many times have you followed up?'),
      urgency: z.enum(['low', 'medium', 'high']).default('medium').describe('How urgent is this?'),
    }),
    execute: async ({
      originalRequest,
      recipient,
      daysSinceOriginal,
      previousFollowUps,
      urgency,
    }) => {
      await Promise.resolve();
      const rec = generateFollowUpStrategy(daysSinceOriginal, previousFollowUps, urgency);
      let response = `📬 **Follow-Up Strategy**\n\n**Original request:** ${originalRequest}\n**To:** ${recipient}\n`;
      response += `**Days elapsed:** ${daysSinceOriginal}\n**Previous follow-ups:** ${previousFollowUps}\n\n`;
      response += `**Recommendation:** ${rec.action}\n\n**Suggested message:**\n"${rec.script}"\n\n`;
      response += `**Timing:** ${rec.timing}\n\n**Pro tip:** ${rec.tip}\n\nWant me to draft something different?`;
      return response;
    },
  });
}

function buildAnalyzeIncomingMessage(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('analyzeIncomingMessage'),
    parameters: z.object({
      incomingMessage: z.string().describe('The message they received'),
      sender: z.string().describe('Who sent it (name, relationship, role)'),
      userContext: z.string().optional().describe("Any context about the user's situation"),
      userGoal: z.string().optional().describe('What outcome does user want from their response?'),
    }),
    execute: async ({ incomingMessage, sender, userGoal }) => {
      getLogger().info(
        { sender, messageLength: incomingMessage.length },
        '📨 Alex: Analyzing incoming message'
      );
      await Promise.resolve();
      const analysis = analyzeIncomingContent(incomingMessage);
      let response = `📨 **Message Analysis**\n\n**From:** ${sender}\n\n`;
      response += `**Their tone:** ${analysis.senderTone}\n**Likely intent:** ${analysis.likelyIntent}\n**Urgency level:** ${analysis.urgency}\n\n`;
      response += `**What they're asking for:**\n`;
      for (const point of analysis.keyPoints) response += `• ${point}\n`;
      response += '\n';
      if (analysis.subtext) response += `**Reading between the lines:** ${analysis.subtext}\n\n`;
      response += `**Recommended response approach:**\n• Tone: ${analysis.recommendedResponseTone}\n`;
      response += `• Priority: ${analysis.responsePriority}\n• Key things to address: ${analysis.mustAddress.join(', ')}\n\n`;
      const draft = generateResponseToMessage(
        incomingMessage,
        sender,
        userGoal || 'address their request professionally',
        analysis
      );
      response += `**Draft Response:**\n---\n${draft}\n---\n\nDoes this capture what you want to say? I can adjust the tone or approach.`;
      return response;
    },
  });
}

function buildAnalyzeCommPattern(tool: LivekitToolFactory): CoachingTool {
  return tool({
    description: getToolDescription('analyzeCommPattern'),
    parameters: z.object({
      sampleMessages: z
        .string()
        .describe('Examples of messages the user has sent (paste multiple)'),
      context: z
        .string()
        .describe('What kind of communications are these? Work, personal, specific relationship?'),
      challenge: z.string().describe('What communication challenge are they experiencing?'),
    }),
    execute: async ({ sampleMessages, context, challenge }) => {
      getLogger().info({ context }, '🔍 Alex: Analyzing communication patterns');
      await Promise.resolve();
      const patterns = analyzePatterns(sampleMessages);
      let response = `🔍 **Communication Pattern Analysis**\n\n**Context:** ${context}\n**Your challenge:** ${challenge}\n\n**Patterns I noticed:**\n`;
      for (const p of patterns.observed) response += `• ${p}\n`;
      response += '\n';
      if (patterns.strengths.length > 0) {
        response += `**Your strengths:**\n`;
        for (const s of patterns.strengths) response += `✅ ${s}\n`;
        response += '\n';
      }
      if (patterns.growthAreas.length > 0) {
        response += `**Growth opportunities:**\n`;
        for (const a of patterns.growthAreas) response += `🎯 ${a}\n`;
        response += '\n';
      }
      response += `**Specific recommendations:**\n`;
      for (const r of patterns.recommendations) response += `1. ${r}\n`;
      response += `\n**Coaching exercise:** ${patterns.exercise}\n\nWant to work on any of these areas specifically?`;
      return response;
    },
  });
}

export function createToneAndAnalysisTools(tool: LivekitToolFactory): ToneAndAnalysisTools {
  return {
    checkTone: buildCheckTone(tool),
    transformTone: buildTransformTone(tool),
    buildAssertiveResponse: buildAssertiveResponse(tool),
    planFollowUp: buildPlanFollowUp(tool),
    analyzeIncomingMessage: buildAnalyzeIncomingMessage(tool),
    analyzeCommPattern: buildAnalyzeCommPattern(tool),
  };
}
