/**
 * Context Injection Builder
 *
 * Builds all context injections for the LLM during turn processing.
 * Extracted from turn-processor.ts for maintainability.
 *
 * This module handles:
 * - Safety injections (crisis detection, honesty guardrail)
 * - Predictive intelligence & first-turn context (via context-injection/first-turn-context.ts)
 * - Tiered context builders (via context-injection/tiered-builders-runner.ts)
 * - Better Than Human, relationship & value capture (via context-injection/relationship-and-bth.ts)
 * - Response guidance, humanizing, state & dynamics (via context-injection/guidance-and-dynamics.ts)
 */

import type { ContextUserData } from '../../intelligence/context-builders/index.js';
import { diag } from '../../services/diagnostic-logger.js';
import type {
  BundleRuntimeContext,
  ContextInjection,
  EmotionalState,
  IdentityContext,
  ResponseGuidance,
  TrustContextSummary,
  TurnAnalysisResult,
  TurnContext,
} from './types.js';
import {
  buildAmbientAwarenessInjections,
  buildCrisisHistoryInjection,
  buildFunctionCallingReinforcement,
  buildHumanTransferInjections,
  buildSafetyInjections,
  buildSessionDynamicsInjection,
} from './injection-builders/index.js';
import { getHonestyInjection } from '../../intelligence/context-builders/safety/honesty-guardrail.js';
import { filterBuildersByTopic, skipBuilder, type BuilderName } from './topic-builder-filter.js';
import { getBehavioralContextBuilder } from './cached-modules.js';
import type { ConversationDynamicsResult } from './conversation-dynamics.js';
import type { HumanizingResult } from '../../intelligence/context-builders/humanization/humanizing.js';
import { getResponseEnhancements } from '../../speech/index.js';
import { categorizeQuery, compressInjectionContent } from '../shared/prompt-compressor.js';
import { isOptimizationEnabled } from '../shared/performance/latency-feature-flags.js';
import { callerTurnOf } from '../shared/caller-turn-count.js';
import { buildFirstTurnAndPredictiveInjections } from './context-injection/first-turn-context.js';
import { runAndCollectTier2AndTier3 } from './context-injection/tiered-builders-runner.js';
import { appendRelationshipAndBthInjections } from './context-injection/relationship-and-bth.js';
import { appendGuidanceAndDynamicsInjections } from './context-injection/guidance-and-dynamics.js';

/** Result from building context injections. */
export interface ContextInjectionsResult {
  /** All context injections for LLM */
  injections: ContextInjection[];
  /** Trust context summary for post-response monitoring */
  trustContextSummary: TrustContextSummary;
}

/** Build all context injections for the LLM. */
export async function buildContextInjections(
  ctx: TurnContext,
  analysisResult: TurnAnalysisResult,
  emotionalState: EmotionalState,
  responseGuidance: ResponseGuidance,
  identityContext: IdentityContext,
  humanizingResult: HumanizingResult | null,
  bundleRuntimeContext: BundleRuntimeContext | undefined,
  conversationDynamics: ConversationDynamicsResult
): Promise<ContextInjectionsResult> {
  const { services, userData, persona, bundleRuntime, userText } = ctx;
  const { analysis, currentTopic } = analysisResult;
  const injections: ContextInjection[] = [];

  // 1. Identity reinforcement (highest priority)
  if (identityContext.needsReinforcement && identityContext.injection) {
    injections.push({ category: 'identity', content: identityContext.injection, priority: 100 });
  }

  // 2. BEHAVIORAL CONTEXT SYSTEM (replaces legacy context builders)
  const buildIntegratedContext = await getBehavioralContextBuilder();
  const contextUserData: ContextUserData = {
    ...(userData || {}),
    keyMoments: userData.keyMoments?.map((summary) => ({ summary, timestamp: new Date() })),
  };
  const contextInput = {
    userText,
    analysis,
    services,
    userData: contextUserData,
    userProfile: services.userProfile,
    persona,
    bundleRuntime,
    voiceEmotion: userData.voiceEmotion
      ? {
          emotion: userData.voiceEmotion.primary || 'neutral',
          confidence: userData.voiceEmotion.confidence || 0.5,
          speechRate: userData.voiceEmotion.prosody?.speechRate,
        }
      : undefined,
  };

  // 2a. SAFETY FIRST: Crisis Detection
  const safetyInjections = await buildSafetyInjections({
    userText,
    services,
    userData,
    persona,
    analysis,
    currentTopic,
    emotionalState,
  });
  injections.push(...safetyInjections);

  // 2b. HONESTY GUARDRAIL
  const sessionId = services.sessionId || 'unknown';
  const resolvedUserId = services.userId || 'unknown';
  const honestyInjection = getHonestyInjection(sessionId, userText);
  if (honestyInjection) {
    injections.push({ category: 'honesty', content: honestyInjection, priority: 99 });
  }

  // 2b-2. FUNCTION CALLING REINFORCEMENT
  const currentTurnCount = userData.turnCount || 1;
  const functionCallingReinforcement = buildFunctionCallingReinforcement(
    userText,
    currentTurnCount
  );
  if (functionCallingReinforcement) {
    injections.push(functionCallingReinforcement);
    diag.debug('Function calling reinforcement added', { turnCount: currentTurnCount });
  }

  // 2c-2g. PREDICTIVE + FIRST-TURN CONTEXT (all run in PARALLEL)
  const firstTurnInjections = await buildFirstTurnAndPredictiveInjections({
    userId: services.userId,
    isFirstTurn: (userData.turnCount || 0) === 0,
    currentEmotion: analysis.emotion.primary,
    currentTopic,
    loadTeamHuddleContent: async (uid: string) => {
      const { generateTeamHuddle, formatTeamHuddleForLLM } =
        await import('../../services/cross-persona/team-huddle.js');
      const huddle = await generateTeamHuddle(uid);
      return huddle.observations.length > 0 ? formatTeamHuddleForLLM(huddle) : null;
    },
  });
  injections.push(...firstTurnInjections);

  // TIERED CONTEXT BUILDERS (LATENCY OPTIMIZED)
  const topicCategory = analysis.topics?.category;
  const builderFilter = filterBuildersByTopic(topicCategory, userText, userData.turnCount || 0);
  if (builderFilter.skip.size > 0) {
    diag.debug('Topic-based builder filtering', {
      topic: topicCategory || 'general',
      skipping: Array.from(builderFilter.skip).join(', '),
      estimatedSavingsMs: builderFilter.estimatedSavingsMs,
    });
  }

  const runIfRelevant = async <T>(
    builder: BuilderName,
    builderFn: () => Promise<T>,
    fallback: T
  ): Promise<T> => {
    if (builderFilter.skip.has(builder)) {
      return skipBuilder(fallback);
    }
    return builderFn();
  };

  const withTimeout = async <T>(
    promise: Promise<T>,
    timeoutMs: number,
    fallback: T,
    name: string
  ): Promise<T> => {
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          setTimeout(() => reject(new Error(`Timeout: ${name}`)), timeoutMs);
        }),
      ]);
    } catch {
      diag.debug(`Context builder timeout: ${name}`, { timeoutMs });
      return fallback;
    }
  };

  // TIER 1: CRITICAL BUILDERS (with safety timeout)
  const TIER1_TIMEOUT_MS = 120;
  const behavioralFallback: Awaited<ReturnType<typeof buildIntegratedContext>> = {
    behavioralDirective: '',
    awarenessFacts: '',
    toolGuidance: '',
    compactDirective: '',
    highEmotionMode: false,
    metrics: { mode: 'behavioral', behavioralBuildersRun: 0, totalDurationMs: 0 },
  };

  const [behavioralResult, humanTransferInjection, crisisHistoryInjection] = await Promise.all([
    withTimeout(
      buildIntegratedContext(contextInput),
      TIER1_TIMEOUT_MS,
      behavioralFallback,
      'buildIntegratedContext'
    ),
    buildHumanTransferInjections(
      userText,
      services.userId,
      services.sessionId,
      callerTurnOf(userData)
    ),
    buildCrisisHistoryInjection(services.userId, services.sessionId, callerTurnOf(userData)),
  ]);

  // TIER 2 + TIER 3: Run in PARALLEL & collect
  const trustContextSummary = await runAndCollectTier2AndTier3(
    {
      ctx,
      analysisResult,
      emotionalState,
      resolvedUserId,
      sessionId,
      runIfRelevant,
      withTimeout,
    },
    behavioralResult,
    injections
  );

  if (humanTransferInjection) {
    injections.push(humanTransferInjection);
    diag.info('Human transfer awareness added', {
      category: humanTransferInjection.category,
      priority: humanTransferInjection.priority,
    });
  }
  if (crisisHistoryInjection) {
    injections.push(crisisHistoryInjection);
    diag.info('Crisis history awareness added (Better Than Human follow-up)', {
      category: crisisHistoryInjection.category,
      priority: crisisHistoryInjection.priority,
    });
  }

  // Session dynamics, relationship stage, Better Than Human, ambient & value capture
  const now = new Date();
  await appendRelationshipAndBthInjections({
    ctx,
    analysisResult,
    resolvedUserId,
    hour: now.getHours(),
    dayOfWeek: now.getDay(),
    injections,
  });

  // Post-tier response guidance, humanizing, naturalness, state, referral & dynamics
  await appendGuidanceAndDynamicsInjections({
    ctx,
    analysisResult,
    emotionalState,
    responseGuidance,
    humanizingResult,
    bundleRuntimeContext,
    conversationDynamics,
    resolvedUserId,
    injections,
  });

  // Sort by priority (highest first)
  injections.sort((a, b) => b.priority - a.priority);

  // WS3: Prompt compression — reduce token count for simple queries
  let finalInjections = injections;
  if (isOptimizationEnabled('PROMPT_COMPRESSION')) {
    const complexity = categorizeQuery(userText);
    finalInjections = compressInjectionContent(injections, complexity);
    if (finalInjections.length !== injections.length) {
      diag.debug('WS3: Prompt compressed', {
        complexity,
        before: injections.length,
        after: finalInjections.length,
      });
    }
  }

  return {
    injections: finalInjections,
    trustContextSummary,
  };
}

/**
 * Build only fast, non-I/O context injections.
 *
 * Used when WS1 speculative pre-computation provides the expensive injections
 * (memory, superhuman, cross-persona). Runs only sync/fast builders.
 */
export async function buildQuickBuildersOnly(
  ctx: TurnContext,
  analysisResult: TurnAnalysisResult,
  emotionalState: EmotionalState,
  responseGuidance: ResponseGuidance,
  identityContext: IdentityContext,
  _conversationDynamics: ConversationDynamicsResult
): Promise<ContextInjection[]> {
  const { services, userData, persona, userText } = ctx;
  const { analysis, currentTopic } = analysisResult;
  const injections: ContextInjection[] = [];

  if (identityContext.needsReinforcement && identityContext.injection) {
    injections.push({ category: 'identity', content: identityContext.injection, priority: 100 });
  }

  const safetyInjections = await buildSafetyInjections({
    userText,
    services,
    userData,
    persona,
    analysis,
    currentTopic,
    emotionalState,
  });
  injections.push(...safetyInjections);

  const sessionId = services.sessionId || 'unknown';
  const honestyInjection = getHonestyInjection(sessionId, userText);
  if (honestyInjection) {
    injections.push({ category: 'honesty', content: honestyInjection, priority: 99 });
  }

  const fcReinforcement = buildFunctionCallingReinforcement(userText, userData.turnCount || 1);
  if (fcReinforcement) injections.push(fcReinforcement);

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

  const sessionDynamicsInjection = buildSessionDynamicsInjection(services.sessionId);
  if (sessionDynamicsInjection) injections.push(sessionDynamicsInjection);

  injections.push(...buildAmbientAwarenessInjections(userData));

  const turnCount = userData.turnCount || 0;
  const enhancements = getResponseEnhancements({
    personaId: persona.id,
    turnCount,
    userEmotion: analysis.emotion.primary,
    topicWeight: 'medium',
    isQuestion: userText.includes('?'),
    isFollowUp: turnCount > 0,
    isGreeting: turnCount === 0,
    isPositiveMoment:
      analysis.emotion.primary === 'joy' || analysis.emotion.primary === 'anticipation',
  });
  if (enhancements.prefix) {
    injections.push({
      category: 'response_prefix',
      content: `[RESPONSE STYLE]\nStart your response with: "${enhancements.prefix.replace(/<[^>]+>/g, '')}"\nThen continue with your substantive response.\n\nNEVER SAY: "Good question", "Great question", "Well...", "That's a great point" - these are AI cliches. Just respond naturally.`,
      priority: 15,
    });
  }

  if (userData.conversationState) {
    const convSummary = userData.conversationState.getSummaryForLLM();
    if (convSummary) {
      injections.push({
        category: 'conversation_state',
        content: `[CONVERSATION STATE]\n${convSummary}`,
        priority: 10,
      });
    }
  }

  if (userData.dataCaptureAcknowledgment) {
    injections.push({
      category: 'data_capture',
      content: `[SAVED DATA: ${userData.dataCaptureAcknowledgment} - Acknowledge this naturally in your response, e.g., "Got it, I've saved that."]`,
      priority: 75,
    });
    userData.dataCaptureAcknowledgment = undefined;
  }

  injections.sort((a, b) => b.priority - a.priority);
  return injections;
}
