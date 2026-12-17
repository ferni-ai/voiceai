/**
 * Voice Agent Integration for Semantic Router
 *
 * Integrates the semantic router into the voice agent pipeline:
 * 1. Pre-LLM: Route clear tool requests directly
 * 2. LLM Hint: Pass tool suggestions to LLM for ambiguous cases
 * 3. Post-LLM Fallback: Catch tool intents the LLM missed
 *
 * @module tools/semantic-router/voice-integration
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  calibrateConfidence,
  detectToolChain,
  enhanceWithLearning,
  extractNEREntities,
  getDeepContext,
  getStreamingRouter,
  handleExplicitCorrection,
  learnToolSequence,
  recordOutcome,
  resolveForTool,
  updateContextWithInput,
  updateContextWithToolResult,
  type LearningContext,
  type StreamingSignal,
} from './advanced/index.js';
import {
  batchSimilarityOptimized,
  topKSimilarityOptimized,
} from './embedding-worker-integration.js';
import { autoDetectAndLoadLocale, getLocale } from './i18n/index.js';
import { pronounLogFields } from './pronoun-log-fields.js';
import { mightNeedTool, type SemanticRouter } from './router.js';
import type { SemanticRouterResult } from './types.js';
import { createAndInitializeVoiceRouter } from './voice-router-init.js';
import {
  clearFeedbackStats,
  clearRouterMetrics,
  computeFeedbackSummary,
  computeToolConfidenceAdjustment,
  readAllToolFeedbackStats,
  readRouterMetrics,
  readToolFeedbackStats,
  recordFeedbackOutcome,
} from './voice-feedback-loop.js';
import { detectMissedToolIntent, generateLLMHint } from './voice-llm-hints.js';
import type {
  RouterMetrics,
  ToolExecutionOutcome,
  ToolFeedbackStats,
  VoiceRouterContext,
  VoiceRouterResult,
  WarmStartContext,
} from './voice-router-types.js';
import {
  analyzeVoiceProsodySignals,
  applyEmotionAndTrajectoryBoosts,
  buildExecuteRoutingExplanation,
  type ProsodyRoutingSignals,
} from './voice-routing-boosts.js';
import {
  deleteWarmStartSession,
  hasWarmStartSession,
  readWarmStartContext,
  runWarmStartSession,
} from './voice-warm-start.js';

export type { StreamingSignal, ToolExecutionOutcome, VoiceRouterContext, VoiceRouterResult };

const log = createLogger({ module: 'semantic-router:voice' });

let initialized = false;
let initPromise: Promise<void> | null = null;
let router: SemanticRouter | null = null;

/** Pre-warm the semantic router for a session before the first user turn. */
export async function warmStartSession(context: WarmStartContext): Promise<{
  success: boolean;
  preloadedTools: string[];
  primedTopics: string[];
}> {
  return runWarmStartSession(context, async () => {
    if (!initialized || !router) {
      await initializeVoiceRouter();
    }
  });
}

export function isSessionWarmStarted(sessionId: string): boolean {
  return hasWarmStartSession(sessionId);
}

export function getWarmStartContext(sessionId: string): WarmStartContext | null {
  return readWarmStartContext(sessionId);
}

export function clearWarmStartSession(sessionId: string): void {
  deleteWarmStartSession(sessionId);
}

/** Initialize the voice semantic router. */
export async function initializeVoiceRouter(): Promise<void> {
  if (initPromise) return initPromise;
  if (initialized) return;

  initPromise = doInitializeVoiceRouter();
  try {
    await initPromise;
  } finally {
    initPromise = null;
  }
}

async function doInitializeVoiceRouter(): Promise<void> {
  if (initialized) return;
  const created = await createAndInitializeVoiceRouter();
  // eslint-disable-next-line require-atomic-updates
  router = created;
  // eslint-disable-next-line require-atomic-updates
  initialized = true;
}

async function executeDirectAction(
  activeRouter: SemanticRouter,
  action: Extract<SemanticRouterResult['action'], { type: 'execute' }>,
  routingResult: SemanticRouterResult,
  context: VoiceRouterContext,
  learningContext: LearningContext,
  currentTurn: number,
  startTime: number,
  detectedLocale: string,
  toolChain: VoiceRouterResult['toolChain'],
  contextEnhancements: VoiceRouterResult['contextEnhancements'],
  prosody: ProsodyRoutingSignals
): Promise<VoiceRouterResult> {
  log.info(
    {
      toolId: action.toolId,
      confidence: action.confidence,
      argKeys: Object.keys(action.args ?? {}),
    },
    'Auto-executing tool'
  );

  const { hasDomainMapping, executeDomainTool } = await import('./domain-bridge/index.js');
  const execCtx = {
    userId: context.userId,
    sessionId: context.sessionId,
    personaId: context.personaId,
    conversationHistory: context.conversationHistory,
    services: undefined,
  };

  let toolResult;
  if (hasDomainMapping(action.toolId)) {
    toolResult = await executeDomainTool(action.toolId, action.args || {}, execCtx);
    log.info(
      { toolId: action.toolId, success: toolResult.success },
      '🔗 Domain bridge execution complete'
    );
  } else {
    toolResult = await activeRouter.execute(action.toolId, action.args, execCtx);
  }

  try {
    const { markToolExecutedBySemanticRouter } =
      await import('../../agents/shared/sanitizer/index.js');
    markToolExecutedBySemanticRouter(context.sessionId, action.toolId);
  } catch (err) {
    log.warn(errorFields(err), 'Failed to mark tool as executed for deduplication');
  }

  updateContextWithToolResult(context.sessionId, action.toolId, toolResult, currentTurn);
  learnToolSequence(context.sessionId, [...context.recentTools, action.toolId]);

  recordOutcome(learningContext, {
    actualToolUsed: action.toolId,
    wasCorrection: false,
    wasSuccess: toolResult.success,
  }).catch((err) => log.warn(errorFields(err), 'Failed to record outcome'));

  const routingExplanation = buildExecuteRoutingExplanation(
    action.toolId,
    action.confidence,
    routingResult,
    contextEnhancements,
    prosody.prosodyBoost
  );

  return {
    bypassLLM: true,
    toolResult,
    routingResult,
    processingTimeMs: performance.now() - startTime,
    detectedLocale,
    toolChain,
    contextEnhancements,
    ...prosody,
    routingExplanation,
    spokenExplanation: routingExplanation.userFriendlyExplanation,
  };
}

function getTimeOfDay(): string {
  const hour = new Date().getHours();
  if (hour < 6) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/** Route user input through the semantic router before sending to the LLM. */
export async function routeVoiceInput(
  inputText: string,
  context: VoiceRouterContext
): Promise<VoiceRouterResult> {
  const startTime = performance.now();

  if (!initialized || !router) {
    await initializeVoiceRouter();
  }
  const activeRouter = router as SemanticRouter;

  let detectedLocale = context.locale || getLocale();
  if (!context.locale) {
    try {
      detectedLocale = await autoDetectAndLoadLocale(inputText);
      if (detectedLocale !== 'en') {
        log.debug({ detectedLocale, inputLength: inputText.length }, 'Language auto-detected');
      }
    } catch {
      detectedLocale = 'en';
    }
  }

  const deepContext = getDeepContext(context.sessionId);
  updateContextWithInput(context.sessionId, inputText, deepContext.currentTurn);

  const chainDetection = detectToolChain(inputText, {
    recentTools: context.recentTools,
    timeOfDay: getTimeOfDay(),
  });
  let toolChain: VoiceRouterResult['toolChain'];
  if (chainDetection.chainId) {
    toolChain = {
      chainId: chainDetection.chainId,
      chainName: chainDetection.chainName || '',
      predictedSteps: chainDetection.predictedSteps.map((s) => s.toolId),
    };
    log.debug(
      { chainId: chainDetection.chainId, steps: toolChain.predictedSteps },
      'Tool chain detected'
    );
  }

  const prosody = analyzeVoiceProsodySignals(context);

  if (!mightNeedTool(inputText)) {
    const routingResult = await activeRouter.route(inputText, context);
    return {
      bypassLLM: false,
      routingResult,
      processingTimeMs: performance.now() - startTime,
      detectedLocale,
      toolChain,
      ...prosody,
    };
  }

  const learningContext: LearningContext = {
    userId: context.userId,
    sessionId: context.sessionId,
    personaId: context.personaId,
    inputText,
    inputLocale: detectedLocale,
    routingResult: null as unknown as SemanticRouterResult,
    conversationHistory: context.conversationHistory.map((t) => ({ role: t.role, text: t.text })),
    recentTools: context.recentTools,
  };

  const routingResult = await activeRouter.route(inputText, context);
  applyEmotionAndTrajectoryBoosts(routingResult, context, prosody.emotionalArc);

  learningContext.routingResult = routingResult;
  await enhanceWithLearning(learningContext);

  if (routingResult.matches.length > 0) {
    routingResult.matches[0].confidence = calibrateConfidence(routingResult.matches[0].confidence);
  }

  let contextEnhancements: VoiceRouterResult['contextEnhancements'];
  if (routingResult.matches.length > 0) {
    const toolId = routingResult.matches[0].toolId;
    const resolvedPronouns = resolveForTool(inputText, toolId, deepContext);
    contextEnhancements = {
      resolvedPronouns,
      currentTopic: deepContext.currentTopic?.name || null,
      entityCount: deepContext.entities.size,
    };
    if (Object.keys(resolvedPronouns).length > 0) {
      log.debug(pronounLogFields(resolvedPronouns, toolId), 'Pronouns resolved');
    }
  }

  const { action } = routingResult;
  if (action.type === 'execute') {
    return executeDirectAction(
      activeRouter,
      action,
      routingResult,
      context,
      learningContext,
      deepContext.currentTurn,
      startTime,
      detectedLocale,
      toolChain,
      contextEnhancements,
      prosody
    );
  }

  const hintedActions = new Set(['confirm', 'hint', 'disambiguate', 'clarify']);
  return {
    bypassLLM: false,
    ...(hintedActions.has(action.type) ? { llmHint: generateLLMHint(action.type, action) } : {}),
    routingResult,
    processingTimeMs: performance.now() - startTime,
    detectedLocale,
    toolChain,
    contextEnhancements,
    ...prosody,
  };
}

export async function checkMissedToolIntent(
  userInput: string,
  llmResponse: string,
  context: VoiceRouterContext
): Promise<{
  missedTool: boolean;
  suggestedTool?: string;
  suggestedArgs?: Record<string, unknown>;
}> {
  return detectMissedToolIntent(router, userInput, llmResponse, context);
}

export function getVoiceRouter(): SemanticRouter | null {
  return router;
}

export function isVoiceRouterInitialized(): boolean {
  return initialized;
}

export function getRouterMetrics(): RouterMetrics {
  return readRouterMetrics();
}

export function resetRouterMetrics(): void {
  clearRouterMetrics();
}

export async function recordUserCorrection(
  userId: string,
  inputText: string,
  wrongTool: string | null,
  correctTool: string
): Promise<void> {
  await handleExplicitCorrection(userId, inputText, wrongTool, correctTool);
  log.info(
    { userId, from: wrongTool, to: correctTool, inputLength: inputText.length },
    'User correction recorded'
  );
}

export async function recordToolSuccess(
  context: VoiceRouterContext,
  inputText: string,
  toolId: string
): Promise<void> {
  const learningContext: LearningContext = {
    userId: context.userId,
    sessionId: context.sessionId,
    personaId: context.personaId,
    inputText,
    inputLocale: context.locale || 'en',
    routingResult: null as unknown as SemanticRouterResult,
    conversationHistory: context.conversationHistory.map((t) => ({ role: t.role, text: t.text })),
    recentTools: context.recentTools,
  };
  await recordOutcome(learningContext, {
    actualToolUsed: toolId,
    wasCorrection: false,
    wasSuccess: true,
  });
}

export { getDeepContext, clearDeepContext as clearSessionContext } from './advanced/index.js';

export async function processPartialTranscript(
  sessionId: string,
  partialTranscript: string
): Promise<StreamingSignal | null> {
  return getStreamingRouter().processPartial(sessionId, partialTranscript);
}

export function onStreamingSignal(
  sessionId: string,
  callback: (signal: StreamingSignal) => void
): () => void {
  return getStreamingRouter().onSignal(sessionId, callback);
}

export function startStreamingSession(sessionId: string): void {
  getStreamingRouter().startSession(sessionId);
}

export function endStreamingSession(sessionId: string): {
  signalsEmitted: number;
  finalToolId: string | null;
  finalConfidence: number;
} {
  const state = getStreamingRouter().endSession(sessionId);
  return {
    signalsEmitted: state?.emittedSignals.length ?? 0,
    finalToolId: state?.currentBest.toolId ?? null,
    finalConfidence: state?.currentBest.confidence ?? 0,
  };
}

export { extractNEREntities };

export async function recordToolExecutionOutcome(
  sessionId: string,
  outcome: ToolExecutionOutcome
): Promise<void> {
  return recordFeedbackOutcome(sessionId, outcome);
}

export function getToolFeedbackStats(toolId: string): ToolFeedbackStats | null {
  return readToolFeedbackStats(toolId);
}

export function getAllToolFeedbackStats(): Record<string, ToolFeedbackStats> {
  return readAllToolFeedbackStats();
}

export function getFeedbackSummary(): ReturnType<typeof computeFeedbackSummary> {
  return computeFeedbackSummary();
}

export function getToolPerformanceConfidenceAdjustment(toolId: string): number {
  return computeToolConfidenceAdjustment(toolId);
}

export function resetFeedbackStats(): void {
  clearFeedbackStats();
}

export { batchSimilarityOptimized, topKSimilarityOptimized };
