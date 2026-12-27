/**
 * Response Guidance & Humanizing Context Injections
 *
 * Appends task wisdom, response length/topic/pacing, human-level & cross-persona
 * insights, emotional/story/memory surfacing, and humanizing injections before
 * delegating sections 12–16 to `runtime-and-dynamics.ts`.
 *
 * @module agents/processors/context-injection/guidance-and-dynamics
 */

import {
  formatHumanizingForPrompt,
  type HumanizingResult,
} from '../../../intelligence/context-builders/humanization/humanizing.js';
import {
  buildConversationHumanizingContext,
  formatConversationHumanizingForPrompt,
} from '../../../intelligence/context-builders/humanization/conversation-humanizing.js';
import { getTaskManagerCached } from '../cached-modules.js';
import type { ConversationDynamicsResult } from '../conversation-dynamics.js';
import {
  buildCrossPersonaInsightsInjection,
  buildHumanLevelInjections,
} from '../injection-builders/index.js';
import type {
  BundleRuntimeContext,
  ContextInjection,
  EmotionalState,
  ResponseGuidance,
  TurnAnalysisResult,
  TurnContext,
} from '../types.js';
import { appendRuntimeAndDynamicsInjections } from './runtime-and-dynamics.js';

export interface GuidanceAndDynamicsParams {
  ctx: TurnContext;
  analysisResult: TurnAnalysisResult;
  emotionalState: EmotionalState;
  responseGuidance: ResponseGuidance;
  humanizingResult: HumanizingResult | null;
  bundleRuntimeContext: BundleRuntimeContext | undefined;
  conversationDynamics: ConversationDynamicsResult;
  resolvedUserId: string;
  injections: ContextInjection[];
}

function appendEmotionalAndHumanizingInjections(params: GuidanceAndDynamicsParams): void {
  const { ctx, analysisResult, emotionalState, responseGuidance, humanizingResult, injections } =
    params;
  const { services, userData, persona, bundleRuntime, userText } = ctx;
  const { analysis } = analysisResult;

  if (emotionalState.responseGuidance) {
    injections.push({
      category: 'emotional_guidance',
      content: emotionalState.responseGuidance,
      priority: 33,
    });
  }
  if (emotionalState.transitionPhrase) {
    injections.push({
      category: 'emotional_transition',
      content: `[EMOTIONAL SHIFT DETECTED: Consider acknowledging with something like: "${emotionalState.transitionPhrase}"]`,
      priority: 32,
    });
  }
  if (responseGuidance.storyOpportunity) {
    injections.push({
      category: 'story_opportunity',
      content: `[STORY OPPORTUNITY: Consider sharing this story: "${responseGuidance.storyOpportunity.story}..." Transition: "${responseGuidance.storyOpportunity.transitionPhrase}"]`,
      priority: 30,
    });
  }
  if (ctx.proactiveSurfacing && ctx.proactiveSurfacing.length > 0) {
    const surfacingLines = ctx.proactiveSurfacing
      .slice(0, 2)
      .map((opp) => `- ${opp.naturalPhrasing}`);
    injections.push({
      category: 'proactive_memory',
      content: `[MEMORY SURFACING - Consider mentioning naturally if relevant]\n${surfacingLines.join('\n')}\n(Only mention if it flows naturally - don't force it)`,
      priority: 29,
    });
  }
  if (humanizingResult && humanizingResult.injections.length > 0) {
    const humanizingPrompt = formatHumanizingForPrompt(humanizingResult);
    if (humanizingPrompt) {
      injections.push({ category: 'humanizing', content: humanizingPrompt, priority: 28 });
    }
  }

  try {
    const convHumanizingInjections = buildConversationHumanizingContext({
      userText,
      analysis,
      services,
      userData: {
        ...userData,
        keyMoments: userData.keyMoments?.map((s) => ({ summary: s, timestamp: new Date() })),
      },
      userProfile: services.userProfile,
      persona,
      bundleRuntime,
      personaId: persona.id,
      turnNumber: userData.turnCount ?? 0,
      wasPersonalSharing:
        (analysis.emotion.distressLevel ?? 0) > 0.5 || analysis.emotion.intensity > 0.7,
    });
    if (convHumanizingInjections.length > 0) {
      const prompt = formatConversationHumanizingForPrompt(convHumanizingInjections);
      if (prompt) {
        injections.push({ category: 'conversation_humanizing', content: prompt, priority: 25 });
      }
    }
  } catch {
    // Non-fatal
  }
}

/** Append post-tier guidance, humanizing, naturalness, state, referral, and dynamics injections. */
export async function appendGuidanceAndDynamicsInjections(
  params: GuidanceAndDynamicsParams
): Promise<void> {
  const {
    ctx,
    analysisResult,
    emotionalState,
    responseGuidance,
    bundleRuntimeContext,
    conversationDynamics,
    resolvedUserId,
    injections,
  } = params;
  const { services, userData, persona, userText } = ctx;
  const { analysis, currentTopic } = analysisResult;

  try {
    const taskManager = await getTaskManagerCached();
    const taskContext = taskManager.processUserTurn(analysis, userText, {
      isReturningUser: userData.isReturningUser,
    });
    if (taskContext.length > 0) {
      injections.push({
        category: 'tasks',
        content: `[TASK GUIDANCE]\n${taskContext.join('\n\n')}`,
        priority: 70,
      });
    }
  } catch {
    // Non-fatal
  }

  injections.push({
    category: 'response_length',
    content: responseGuidance.length.guidance,
    priority: 60,
  });
  if (responseGuidance.topicTransition) {
    injections.push({
      category: 'topic_transition',
      content: responseGuidance.topicTransition,
      priority: 55,
    });
  }
  if (responseGuidance.pacing) {
    injections.push({
      category: 'pacing',
      content: `[PACING GUIDANCE]\n${responseGuidance.pacing}`,
      priority: 50,
    });
  }

  const [humanLevelInjections, insightsInjection] = await Promise.all([
    buildHumanLevelInjections({
      services,
      userData,
      userText,
      analysis,
      currentTopic,
      humorGuidance: responseGuidance.humor,
      logger: ctx.logger,
    }),
    buildCrossPersonaInsightsInjection(services, persona.id),
  ]);
  injections.push(...humanLevelInjections);
  if (insightsInjection) injections.push(insightsInjection);

  appendEmotionalAndHumanizingInjections(params);

  await appendRuntimeAndDynamicsInjections({
    ctx,
    analysisResult,
    emotionalState,
    bundleRuntimeContext,
    conversationDynamics,
    resolvedUserId,
    injections,
  });
}
