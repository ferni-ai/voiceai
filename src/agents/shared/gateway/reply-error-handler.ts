/**
 * Error Handling & Recovery for Generate Reply Gateway
 *
 * Classifies LLM/gateway errors, manages active-response cooldowns, triggers
 * proactive reconnection and graceful exit thresholds, and invokes fallback TTS.
 *
 * @module gateway/reply-error-handler
 */

import { sayInOwnWords } from '../../../speech/direction/index.js';
import { getLogger } from '../../../utils/safe-logger.js';
import { recordFailedRequest, shouldAttemptReconnection } from '../openai-health-monitor.js';
import { onGenerationComplete } from '../response-orchestrator-state.js';
import { extractLLMErrorDetails } from './error-analysis.js';
import { handleGeminiDeath, triggerGracefulExit } from './reconnection.js';
import type { SessionState } from './session-state.js';
import type { GatewayResult } from './types.js';

const log = getLogger();
const GRACEFUL_EXIT_THRESHOLD = 3;

export interface ReplyErrorParams {
  error: unknown;
  sessionId: string;
  state: SessionState;
  context: string;
  priority: 'high' | 'normal' | 'low';
  fallbackMessage?: string;
  startTime: number;
}

function handleActiveResponseError(
  sessionId: string,
  state: SessionState,
  context: string,
  latencyMs: number
): GatewayResult {
  state.activeResponseErrorCount++;
  state.lastActiveResponseErrorAt = Date.now();
  state.hasActiveResponse = true;
  state.activeResponseStartedAt = Date.now();
  state.activeResponseContext = 'external-active';

  if (state.activeResponseErrorCount <= 2) {
    log.warn(
      { sessionId, context, errorCount: state.activeResponseErrorCount, latencyMs },
      '🛑 [GATEWAY] OpenAI has active response - entering cooldown'
    );
  } else if (state.activeResponseErrorCount === 3) {
    log.warn(
      { sessionId, context, errorCount: state.activeResponseErrorCount },
      '🛑 [GATEWAY] Multiple active_response errors - suppressing further logs'
    );
  }

  state.consecutiveFailures = Math.max(0, state.consecutiveFailures - 1);
  return {
    success: false,
    usedFallback: false,
    error: 'Active response in progress (cooldown activated)',
    latencyMs,
  };
}

function runRecoveryHooks(
  sessionId: string,
  state: SessionState,
  context: string,
  priority: 'high' | 'normal' | 'low',
  errorDetails: ReturnType<typeof extractLLMErrorDetails>,
  latencyMs: number
): GatewayResult | null {
  recordFailedRequest(sessionId, errorDetails.errorType);

  if (shouldAttemptReconnection(sessionId) && !errorDetails.isLLMDead) {
    log.info(
      { sessionId, context },
      '🏥 [GATEWAY] Health monitor recommends reconnection - triggering proactively'
    );
  }

  if (errorDetails.isLLMDead && state.consecutiveFailures >= 2 && priority !== 'low') {
    log.warn(
      { sessionId, context, consecutiveFailures: state.consecutiveFailures },
      '💀 [GATEWAY] Gemini appears dead - attempting proactive reconnection'
    );
    handleGeminiDeath(sessionId)
      .then((reconnected) => {
        if (reconnected) {
          log.info({ sessionId }, '✅ [GATEWAY] Proactive reconnection succeeded');
        }
      })
      .catch((err) => {
        log.error({ error: String(err) }, 'Proactive reconnection failed');
      });
  }

  if (state.consecutiveFailures >= GRACEFUL_EXIT_THRESHOLD) {
    log.error(
      {
        sessionId,
        context,
        consecutiveFailures: state.consecutiveFailures,
        threshold: GRACEFUL_EXIT_THRESHOLD,
      },
      '🚨 [GATEWAY] Too many failures - triggering graceful exit'
    );
    triggerGracefulExit(sessionId).catch((err) => {
      log.error({ error: String(err) }, 'Graceful exit failed');
    });

    return {
      success: false,
      usedFallback: false,
      error: `Graceful exit triggered after ${state.consecutiveFailures} failures`,
      latencyMs,
    };
  }

  return null;
}

export function handleGenerateReplyError(params: ReplyErrorParams): GatewayResult {
  const { error, sessionId, state, context, priority, fallbackMessage, startTime } = params;

  onGenerationComplete(sessionId);
  state.stats.failedCalls++;
  if (priority !== 'low') {
    state.consecutiveFailures++;
  }

  const errorMessage = error instanceof Error ? error.message : String(error);
  const latencyMs = Date.now() - startTime;
  const errorDetails = extractLLMErrorDetails(error);

  if (errorDetails.errorType === 'session_draining') {
    log.debug(
      { sessionId, context, error: errorMessage, latencyMs },
      '🔄 [GATEWAY] Session draining (post-handoff) - skipping gracefully'
    );
    state.consecutiveFailures = Math.max(0, state.consecutiveFailures - 1);
    return {
      success: false,
      usedFallback: false,
      error: 'Session draining after handoff',
      latencyMs,
    };
  }

  if (errorDetails.errorType === 'active_response') {
    return handleActiveResponseError(sessionId, state, context, latencyMs);
  }

  const logData = {
    sessionId,
    context,
    error: errorMessage,
    ...errorDetails,
    consecutiveFailures: state.consecutiveFailures,
    latencyMs,
    priority,
    stackPreview:
      priority === 'low'
        ? undefined
        : error instanceof Error
          ? error.stack?.slice(0, 500)
          : undefined,
  };
  const logMessage = `${priority === 'low' ? '⏭️' : '🚨'} [GATEWAY] Gemini ${priority === 'low' ? 'low-priority skip' : 'error'}: ${errorDetails.errorType} - ${errorMessage.slice(0, 100)}`;
  if (priority === 'low') {
    log.debug(logData, logMessage);
  } else {
    log.error(logData, logMessage);
  }

  const recoveryResult = runRecoveryHooks(
    sessionId,
    state,
    context,
    priority,
    errorDetails,
    latencyMs
  );
  if (recoveryResult) return recoveryResult;

  if (state.circuitBreakerOpenedAt !== undefined && state.consecutiveFailures >= 3) {
    state.circuitBreakerOpenedAt = Date.now();
    log.warn(
      { sessionId, context, error: errorMessage, latencyMs },
      '⚡ [GATEWAY] Half-open test call failed - circuit breaker re-OPEN'
    );
  } else {
    log.warn(
      {
        sessionId,
        context,
        error: errorMessage,
        consecutiveFailures: state.consecutiveFailures,
        latencyMs,
      },
      '❌ [GATEWAY] generateReply failed'
    );
  }

  if (fallbackMessage) {
    try {
      sayInOwnWords(sessionId, fallbackMessage, `fallback:${context}`, {
        allowInterruptions: true,
      });
      return { success: false, usedFallback: true, error: errorMessage, latencyMs };
    } catch {
      /* ignore */
    }
  }

  return { success: false, usedFallback: false, error: errorMessage, latencyMs };
}
