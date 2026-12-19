/**
 * Tone, Assertiveness, Follow-Up & Analysis Tool Handlers
 *
 * Pure formatting and execution logic for tone check/transformation,
 * assertiveness coaching, follow-up strategy, incoming message analysis,
 * and communication pattern analysis.
 *
 * @module tools/domains/communication/coaching/analysis-and-tone-handlers
 */

import { lengthsOf } from '../../../../utils/reply-for-log.js';
import { getLogger } from '../../../../utils/safe-logger.js';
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
} from './tone-and-coaching.js';

export function handleCheckTone(params: { message: string; intendedTone: string }): string {
  const actualTone = detectTone(params.message);
  const match = actualTone.toLowerCase().includes(params.intendedTone.toLowerCase());

  if (match) {
    return `✅ Tone check passed! This reads as ${actualTone}, which matches your intent. Good to send.`;
  } else {
    return `⚠️ Heads up: You're going for "${params.intendedTone}" but this reads more "${actualTone}". Want me to suggest adjustments?`;
  }
}

export function handleTransformTone(params: {
  message: string;
  currentTone: string;
  targetTone: string;
}): string {
  const transformed = transformMessage(params.message, params.targetTone);

  let response = `✨ **Tone Transformation**\n\n`;
  response += `**Original** (${params.currentTone}):\n"${params.message}"\n\n`;
  response += `**Transformed** (${params.targetTone}):\n"${transformed}"\n\n`;
  response += `Better? Want to adjust further?`;

  return response;
}

export function handleBuildAssertiveResponse(params: {
  situation: string;
  currentResponse?: string;
  whatUserWants: string;
  fear?: string;
}): string {
  const { situation, currentResponse, whatUserWants, fear } = params;
  let response = `💪 **Building Assertiveness**\n\n`;
  response += `**Situation:** ${situation}\n`;
  response += `**What you want:** ${whatUserWants}\n\n`;

  if (fear) {
    response += `**Your fear:** ${fear}\n`;
    response += `**Reality check:** ${addressFear(fear)}\n\n`;
  }

  response += `**Assertive Response Framework:**\n\n`;
  response += `1. **Acknowledge** their perspective (shows you hear them)\n`;
  response += `2. **State** what you need (clear, not apologetic)\n`;
  response += `3. **Invite** a path forward (collaborative, not confrontational)\n\n`;

  const assertiveScript = generateAssertiveScript(situation, whatUserWants);
  response += `**Try saying:**\n"${assertiveScript}"\n\n`;

  if (currentResponse) {
    response += `**Comparison:**\n`;
    response += `Your current approach: "${currentResponse}"\n`;
    response += `More assertive version: "${assertiveScript}"\n\n`;
  }

  response += `**Remember:** Being assertive isn't about being aggressive. It's about being clear. Clarity is kindness—to them AND to you.\n\n`;
  response += `Want to practice this, or adjust the wording?`;

  return response;
}

export function handlePlanFollowUp(params: {
  originalRequest: string;
  recipient: string;
  daysSinceOriginal: number;
  previousFollowUps: number;
  urgency: string;
}): string {
  const { originalRequest, recipient, daysSinceOriginal, previousFollowUps, urgency } = params;
  let response = `📬 **Follow-Up Strategy**\n\n`;
  response += `**Original request:** ${originalRequest}\n`;
  response += `**To:** ${recipient}\n`;
  response += `**Days elapsed:** ${daysSinceOriginal}\n`;
  response += `**Previous follow-ups:** ${previousFollowUps}\n\n`;

  const recommendation = generateFollowUpStrategy(daysSinceOriginal, previousFollowUps, urgency);

  response += `**Recommendation:** ${recommendation.action}\n\n`;
  response += `**Suggested message:**\n"${recommendation.script}"\n\n`;
  response += `**Timing:** ${recommendation.timing}\n\n`;
  response += `**Pro tip:** ${recommendation.tip}\n\n`;
  response += `Want me to draft something different?`;

  return response;
}

export function handleAnalyzeIncomingMessage(params: {
  incomingMessage: string;
  sender: string;
  userContext?: string;
  userGoal?: string;
}): string {
  const { incomingMessage, sender, userGoal } = params;
  getLogger().info(
    { ...lengthsOf({ sender }), messageLength: incomingMessage.length },
    '📨 Alex: Analyzing incoming message'
  );

  const analysis = analyzeIncomingContent(incomingMessage);

  let response = `📨 **Message Analysis**\n\n`;
  response += `**From:** ${sender}\n\n`;
  response += `**Their tone:** ${analysis.senderTone}\n`;
  response += `**Likely intent:** ${analysis.likelyIntent}\n`;
  response += `**Urgency level:** ${analysis.urgency}\n\n`;

  response += `**What they're asking for:**\n`;
  for (const point of analysis.keyPoints) {
    response += `• ${point}\n`;
  }
  response += '\n';

  if (analysis.subtext) {
    response += `**Reading between the lines:** ${analysis.subtext}\n\n`;
  }

  response += `**Recommended response approach:**\n`;
  response += `• Tone: ${analysis.recommendedResponseTone}\n`;
  response += `• Priority: ${analysis.responsePriority}\n`;
  response += `• Key things to address: ${analysis.mustAddress.join(', ')}\n\n`;

  const draftResponse = generateResponseToMessage(
    incomingMessage,
    sender,
    userGoal || 'address their request professionally',
    analysis
  );
  response += `**Draft Response:**\n---\n${draftResponse}\n---\n\n`;
  response += `Does this capture what you want to say? I can adjust the tone or approach.`;

  return response;
}

export function handleAnalyzeCommPattern(params: {
  sampleMessages: string;
  context: string;
  challenge: string;
}): string {
  const { sampleMessages, context, challenge } = params;
  getLogger().info(lengthsOf({ context }), '🔍 Alex: Analyzing communication patterns');

  const patterns = analyzePatterns(sampleMessages);

  let response = `🔍 **Communication Pattern Analysis**\n\n`;
  response += `**Context:** ${context}\n`;
  response += `**Your challenge:** ${challenge}\n\n`;

  response += `**Patterns I noticed:**\n`;
  for (const pattern of patterns.observed) {
    response += `• ${pattern}\n`;
  }
  response += '\n';

  if (patterns.strengths.length > 0) {
    response += `**Your strengths:**\n`;
    for (const strength of patterns.strengths) {
      response += `✅ ${strength}\n`;
    }
    response += '\n';
  }

  if (patterns.growthAreas.length > 0) {
    response += `**Growth opportunities:**\n`;
    for (const area of patterns.growthAreas) {
      response += `🎯 ${area}\n`;
    }
    response += '\n';
  }

  response += `**Specific recommendations:**\n`;
  for (const rec of patterns.recommendations) {
    response += `1. ${rec}\n`;
  }
  response += '\n';

  response += `**Coaching exercise:** ${patterns.exercise}\n\n`;
  response += `Want to work on any of these areas specifically?`;

  return response;
}
