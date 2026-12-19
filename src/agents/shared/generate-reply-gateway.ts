/**
 * Generate Reply Gateway
 *
 * SINGLE POINT OF ENTRY for all generateReply calls.
 * Composes pre-execution safeguards, speech-aware timeout execution, error
 * recovery, session prewarm, and backward-compatible gateway re-exports.
 *
 * @module generate-reply-gateway
 */

import { voice } from '@livekit/agents';
import { TOOL_RESPONSE_TIMEOUT_MS } from '../../config/timeouts.js';
import { getLogger } from '../../utils/safe-logger.js';
import {
  markAudioStarted,
  markLLMComplete,
  markLLMFirstToken,
  markLLMRequestSent,
} from './e2e-latency-tracker.js';
import {
  generateReplyBySessionId,
  registerSessionForReconnection,
  setReconnectionCallbacks,
  unregisterSessionForReconnection,
} from './gateway/reconnection.js';
import { handleGenerateReplyError } from './gateway/reply-error-handler.js';
import {
  checkCircuitBreakerAndConcurrency,
  checkSyncEntryGuards,
  clearActiveResponses,
  needsActiveResponseClear,
  waitForHighPriorityReadiness,
} from './gateway/reply-safeguards.js';
import { prewarmSession, prewarmSessionAsync } from './gateway/session-prewarm.js';
import {
  cleanupSessionStateInternal,
  clearPendingLowPriorityResponse,
  getAdaptiveTimeout,
  getGatewayStats,
  getSessionLatencyStats,
  getSessionState,
  getSessionStatesMap,
  hasActiveResponsePending,
  isSessionActive,
  isSessionReady,
  markSessionReady,
  recordTTFB,
  resetSessionState,
  startQuickAckTimer,
  waitForSessionReady,
} from './gateway/session-state.js';
import type { GatewayOptions, GatewayResult } from './gateway/types.js';
import { recordSuccessfulRequest } from './openai-health-monitor.js';
import { cancelSpeculativeExecution } from './performance/speculative-llm.js';
import { onGenerationComplete, onGenerationStarted } from './response-orchestrator-state.js';

const log = getLogger();

setReconnectionCallbacks({
  onSessionRegistered: () => {},
  onSessionUnregistered: () => {},
});

export { TOOL_RESPONSE_TIMEOUT_MS, prewarmSession, prewarmSessionAsync };
export type { GatewayOptions, GatewayResult };
export type GenerateReplyOptions = GatewayOptions;
export type GenerateReplyResult = GatewayResult;
export {
  registerSessionForReconnection,
  unregisterSessionForReconnection,
  generateReplyBySessionId,
};
export {
  getSessionLatencyStats,
  isSessionReady,
  markSessionReady,
  waitForSessionReady,
  isSessionActive,
  resetSessionState,
  getGatewayStats,
  hasActiveResponsePending,
  clearPendingLowPriorityResponse,
};

/** Clean up session state when session ends. */
export function cleanupSessionState(sessionId: string): void {
  cleanupSessionStateInternal(sessionId);
  unregisterSessionForReconnection(sessionId);
  cancelSpeculativeExecution(sessionId);
}

/** Centralized generateReply with all safeguards. */
export async function generateReply(
  session: voice.AgentSession,
  sessionId: string,
  options: GatewayOptions
): Promise<GatewayResult> {
  const {
    instructions,
    allowInterruptions = true,
    context = 'unknown',
    priority = 'normal',
    waitForPlayout = true,
    fallbackMessage,
    timeoutMs = 4000,
  } = options;

  const startTime = Date.now();
  const state = getSessionState(sessionId);
  state.stats.totalCalls++;

  const safeguardParams = {
    session,
    sessionId,
    state,
    context,
    priority,
    fallbackMessage,
    startTime,
  };

  // Run synchronous fast-path guards without yielding a microtask before claiming
  // the in-flight response flags, preventing same-tick concurrent calls from racing.
  const entryBlocked = checkSyncEntryGuards(safeguardParams);
  if (entryBlocked) return entryBlocked;

  if (!state.isReady) {
    const readyBlocked = await waitForHighPriorityReadiness(safeguardParams);
    if (readyBlocked) return readyBlocked;
  }

  const breakerBlocked = checkCircuitBreakerAndConcurrency(safeguardParams);
  if (breakerBlocked) return breakerBlocked;

  if (needsActiveResponseClear(safeguardParams)) {
    await clearActiveResponses(safeguardParams);
  }

  const isSilenceContext = context.includes('silence');
  state.activeSession = session;
  state.pendingCallCount++;
  state.hasActiveResponse = true;
  state.activeResponseStartedAt = Date.now();
  state.activeResponseContext = context;

  if (priority === 'low' && !waitForPlayout) {
    state.hasActiveLowPriorityResponse = true;
    state.lowPriorityResponseStartedAt = Date.now();
  }
  if (isSilenceContext) {
    state.pendingSilenceResponse = true;
    state.pendingSilenceResponseAt = Date.now();
  }

  const isToolResponseContext =
    context.startsWith('json-tool-') ||
    context.startsWith('ftis-tool-') ||
    context.includes('tool-response');
  const effectiveTimeoutMs = isToolResponseContext
    ? Math.max(timeoutMs, TOOL_RESPONSE_TIMEOUT_MS)
    : timeoutMs !== 4000
      ? timeoutMs
      : getAdaptiveTimeout(state);
  if (isToolResponseContext) {
    log.debug(
      { context, requestedTimeout: timeoutMs, effectiveTimeoutMs },
      '🔧 [GATEWAY] Using extended timeout for tool response context'
    );
  }
  const quickAckTimerId = priority === 'high' ? startQuickAckTimer(sessionId, state) : null;

  try {
    log.debug(
      {
        sessionId,
        context,
        instructionChars: instructions.length,
        estimatedTokens: Math.round(instructions.length / 4),
        effectiveTimeoutMs,
        avgTTFB: state.avgTTFB,
      },
      '🚀 [GATEWAY] Calling generateReply'
    );

    let speechStarted = false;
    let firstTokenReceivedAt: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout>;

    const speakingHandler = (event: { newState: string }) => {
      if (event.newState === 'speaking') {
        speechStarted = true;
        if (quickAckTimerId) {
          clearTimeout(quickAckTimerId);
          state.quickAckSent = false;
        }
      }
    };
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, speakingHandler);

    const timeoutPromise = new Promise<void>((resolve, reject) => {
      timeoutId = setTimeout(() => {
        if (speechStarted) {
          log.debug(
            { sessionId, context, effectiveTimeoutMs },
            '⏸️ [GATEWAY] Timeout reached while the agent is speaking - treating as answered'
          );
          resolve();
          return;
        }
        try {
          session.interrupt();
          log.debug(
            { sessionId, context, effectiveTimeoutMs },
            '🛑 [GATEWAY] Session interrupted on timeout (no speech started)'
          );
        } catch (interruptErr) {
          log.debug({ error: String(interruptErr) }, 'Session interrupt failed (non-critical)');
        }
        reject(new Error(`Gateway timeout (${effectiveTimeoutMs}ms)`));
      }, effectiveTimeoutMs);
    });

    markLLMRequestSent(sessionId, context);
    const requestSentAt = Date.now();
    onGenerationStarted(sessionId, context);

    const replyPromise = (async () => {
      const isToolResponse = context.startsWith('json-tool-');
      if (isToolResponse) {
        log.info(
          { sessionId, context, instructionPreview: instructions.slice(0, 200), waitForPlayout },
          '🔧 [GATEWAY] Tool response generateReply STARTED'
        );
      }

      const handle = session.generateReply({ instructions, allowInterruptions });
      if (waitForPlayout) {
        handle.waitForPlayout().catch((err: Error) => {
          log.debug(
            { error: err.message, context },
            '🔇 [GATEWAY] Swallowed dangling playout rejection'
          );
        });
        await handle.waitForPlayout();
        if (isToolResponse) {
          log.info(
            { sessionId, context, durationMs: Date.now() - requestSentAt },
            '✅ [GATEWAY] Tool response generateReply COMPLETED (with playout)'
          );
        }
      } else if (isToolResponse) {
        log.info(
          { sessionId, context },
          '📤 [GATEWAY] Tool response generateReply FIRED (no playout wait)'
        );
      }

      firstTokenReceivedAt = Date.now();
    })();

    replyPromise.catch((err: Error) => {
      log.debug(
        { error: err.message, context },
        '🔇 [GATEWAY] Swallowed dangling generateReply rejection'
      );
    });

    try {
      await Promise.race([replyPromise, timeoutPromise]);
    } finally {
      session.off(voice.AgentSessionEventTypes.AgentStateChanged, speakingHandler);
      clearTimeout(timeoutId!);
      if (quickAckTimerId) clearTimeout(quickAckTimerId);
    }

    markLLMComplete(sessionId);
    if (waitForPlayout) markAudioStarted(sessionId);

    if (firstTokenReceivedAt) {
      const ttfb = firstTokenReceivedAt - requestSentAt;
      recordTTFB(state, ttfb);
      markLLMFirstToken(sessionId);
      log.debug(
        { sessionId, ttfb, avgTTFB: state.avgTTFB, newAdaptiveTimeout: getAdaptiveTimeout(state) },
        '📊 [GATEWAY] TTFB recorded for adaptive timeout'
      );
    }

    const wasCircuitBreakerOpen = state.consecutiveFailures >= 3;
    state.consecutiveFailures = 0;
    state.circuitBreakerOpenedAt = undefined;
    state.lastSuccessAt = Date.now();
    state.stats.successfulCalls++;

    const latencyMs = Date.now() - startTime;
    recordSuccessfulRequest(sessionId, latencyMs);

    if (wasCircuitBreakerOpen) {
      log.info(
        { sessionId, context, latencyMs },
        '✅ [GATEWAY] Circuit breaker CLOSED - recovered!'
      );
    } else {
      log.debug({ sessionId, context, latencyMs }, '✅ [GATEWAY] generateReply succeeded');
    }

    const noSpeechProduced = waitForPlayout && !speechStarted && latencyMs < 500;
    if (noSpeechProduced) {
      log.warn(
        { sessionId, context, latencyMs, speechStarted, waitForPlayout },
        '⚠️ [GATEWAY] Fast response but no speech started - OpenAI may have returned empty/function-only'
      );
    }

    onGenerationComplete(sessionId);
    return { success: true, usedFallback: false, latencyMs, noSpeechProduced };
  } catch (error) {
    return handleGenerateReplyError({
      error,
      sessionId,
      state,
      context,
      priority,
      fallbackMessage,
      startTime,
    });
  } finally {
    state.pendingCallCount--;
    if (waitForPlayout) {
      state.hasActiveResponse = false;
      state.activeResponseStartedAt = undefined;
      state.activeResponseContext = undefined;
    } else {
      const capturedSessionId = sessionId;
      setTimeout(() => {
        const currentState = getSessionStatesMap().get(capturedSessionId);
        if (currentState && currentState.activeResponseContext === context) {
          currentState.hasActiveResponse = false;
          currentState.activeResponseStartedAt = undefined;
          currentState.activeResponseContext = undefined;
          log.debug(
            { sessionId: capturedSessionId, context },
            '⏰ [GATEWAY] Cleared hasActiveResponse after 2s grace period'
          );
        }
      }, 2000);
    }

    if (priority === 'low') {
      state.hasActiveLowPriorityResponse = false;
      state.lowPriorityResponseStartedAt = undefined;
    }
    if (isSilenceContext) {
      state.pendingSilenceResponse = false;
      state.pendingSilenceResponseAt = undefined;
    }
  }
}
