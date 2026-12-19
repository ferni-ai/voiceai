/**
 * Pre-Execution Safeguards for Generate Reply Gateway
 *
 * Debouncing, active-response cooldown, session readiness, circuit breaker,
 * concurrency cap, silence deduplication, and active-response interruption
 * checks run prior to invoking session.generateReply().
 *
 * @module gateway/reply-safeguards
 */

import type { voice } from '@livekit/agents';
import {
  ACTIVE_RESPONSE_COOLDOWN_MS,
  CIRCUIT_BREAKER_RESET_MS,
  DEBOUNCE_MS_LOW,
  DEBOUNCE_MS_NORMAL,
  INTERRUPT_GRACE_PERIOD_MS,
  WAIT_FOR_READY_MS,
} from '../../../config/timeouts.js';
import { sayInOwnWords } from '../../../speech/direction/index.js';
import { getLogger } from '../../../utils/safe-logger.js';
import { isConnectionHealthy } from '../openai-health-monitor.js';
import { waitForSessionReady, type SessionState } from './session-state.js';
import type { GatewayResult } from './types.js';

const log = getLogger();

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export interface SafeguardParams {
  session: voice.AgentSession;
  sessionId: string;
  state: SessionState;
  context: string;
  priority: 'high' | 'normal' | 'low';
  fallbackMessage?: string;
  startTime: number;
}

function trySpeakFallback(sessionId: string, context: string, fallbackMessage?: string): boolean {
  if (!fallbackMessage) return false;
  try {
    sayInOwnWords(sessionId, fallbackMessage, `fallback:${context}`, { allowInterruptions: true });
  } catch {
    /* ignore */
  }
  return true;
}

function checkDebounceAndCooldown(params: SafeguardParams): GatewayResult | null {
  const { sessionId, state, context, priority, startTime } = params;

  const timeSinceLastCall = state.lastCallAt ? Date.now() - state.lastCallAt : Infinity;
  const debounceMs = priority === 'low' ? DEBOUNCE_MS_LOW : DEBOUNCE_MS_NORMAL;
  if (timeSinceLastCall < debounceMs && priority !== 'high') {
    state.stats.debouncedCalls++;
    log.debug(
      { sessionId, context, timeSinceLastCall, debounceMs, priority },
      '⏸️ [GATEWAY] Debouncing rapid call'
    );
    return {
      success: false,
      usedFallback: false,
      debounced: true,
      error: `Debounced: ${timeSinceLastCall}ms < ${debounceMs}ms`,
      latencyMs: Date.now() - startTime,
    };
  }
  state.lastCallAt = Date.now();

  const timeSinceActiveResponseError = state.lastActiveResponseErrorAt
    ? Date.now() - state.lastActiveResponseErrorAt
    : Infinity;

  if (timeSinceActiveResponseError < ACTIVE_RESPONSE_COOLDOWN_MS) {
    if (priority !== 'high') {
      state.stats.debouncedCalls++;
      log.debug(
        {
          sessionId,
          context,
          priority,
          timeSinceError: timeSinceActiveResponseError,
          errorCount: state.activeResponseErrorCount,
        },
        '🛑 [GATEWAY] Blocked during active_response cooldown'
      );
      return {
        success: false,
        usedFallback: false,
        debounced: true,
        error: `Active response cooldown: ${timeSinceActiveResponseError}ms < ${ACTIVE_RESPONSE_COOLDOWN_MS}ms`,
        latencyMs: Date.now() - startTime,
      };
    }
  } else if (state.activeResponseErrorCount > 0) {
    log.debug(
      { sessionId, previousErrorCount: state.activeResponseErrorCount },
      '✅ [GATEWAY] Active response cooldown expired, resetting error count'
    );
    state.activeResponseErrorCount = 0;
  }

  return null;
}

function checkCircuitBreakerAndConcurrency(params: SafeguardParams): GatewayResult | null {
  const { sessionId, state, context, fallbackMessage, startTime } = params;

  if (state.consecutiveFailures >= 3) {
    if (!state.circuitBreakerOpenedAt) {
      state.circuitBreakerOpenedAt = Date.now();
    }

    const timeSinceOpen = Date.now() - state.circuitBreakerOpenedAt;
    if (timeSinceOpen < CIRCUIT_BREAKER_RESET_MS) {
      const timeUntilRetryMs = CIRCUIT_BREAKER_RESET_MS - timeSinceOpen;
      log.debug(
        {
          sessionId,
          context,
          failures: state.consecutiveFailures,
          timeUntilRetryMs,
          retrySec: Math.ceil(timeUntilRetryMs / 1000),
        },
        `⚡ [GATEWAY] Circuit breaker OPEN - ${context} paused (auto-resets in ${Math.ceil(timeUntilRetryMs / 1000)}s)`
      );
      const usedFallback = trySpeakFallback(sessionId, context, fallbackMessage);
      return {
        success: false,
        usedFallback,
        error: 'Circuit breaker open',
        latencyMs: Date.now() - startTime,
      };
    }

    log.info(
      { sessionId, context, timeSinceOpenMs: timeSinceOpen },
      '🔄 [GATEWAY] Circuit breaker HALF-OPEN - allowing test call'
    );
  }

  if (state.pendingCallCount >= 2) {
    log.warn(
      { sessionId, context, pendingCalls: state.pendingCallCount },
      '🚧 [GATEWAY] Too many pending calls - rejecting'
    );
    return {
      success: false,
      usedFallback: false,
      error: 'Too many pending calls',
      queuePosition: state.pendingCallCount,
      latencyMs: Date.now() - startTime,
    };
  }

  if (context.includes('silence') && state.pendingSilenceResponse) {
    const silenceAge = state.pendingSilenceResponseAt
      ? Date.now() - state.pendingSilenceResponseAt
      : 0;
    if (silenceAge < 15_000) {
      log.debug(
        { sessionId, context, silenceAgeMs: silenceAge },
        '🤫 [GATEWAY] Silence response already pending - skipping duplicate'
      );
      return {
        success: false,
        usedFallback: false,
        error: 'Silence response already pending',
        skipped: true,
        latencyMs: Date.now() - startTime,
      };
    }
    log.warn(
      { sessionId, context, silenceAgeMs: silenceAge },
      '🤫 [GATEWAY] Clearing stale silence response flag'
    );
    state.pendingSilenceResponse = false;
    state.pendingSilenceResponseAt = undefined;
  }

  return null;
}

async function clearActiveResponses(params: SafeguardParams): Promise<void> {
  const { session, sessionId, state, context, priority } = params;

  if (state.hasActiveResponse) {
    const timeSinceActive = state.activeResponseStartedAt
      ? Date.now() - state.activeResponseStartedAt
      : 0;
    log.debug(
      { sessionId, context, priority, timeSinceActive, activeContext: state.activeResponseContext },
      '🛑 [GATEWAY] Active response detected - interrupting before new request'
    );
    try {
      session.interrupt();
      await delay(500);
    } catch (interruptErr) {
      log.debug(
        { error: String(interruptErr) },
        'Active response interrupt failed (non-critical, continuing anyway)'
      );
    }
    state.hasActiveResponse = false;
    state.activeResponseStartedAt = undefined;
    state.activeResponseContext = undefined;
  }

  if (state.userInterruptedAt) {
    const timeSinceInterrupt = Date.now() - state.userInterruptedAt;
    if (timeSinceInterrupt < INTERRUPT_GRACE_PERIOD_MS) {
      const remainingMs = INTERRUPT_GRACE_PERIOD_MS - timeSinceInterrupt;
      log.debug(
        { sessionId, context, timeSinceInterrupt, remainingMs },
        '⏳ [GATEWAY] User just interrupted - waiting for grace period'
      );
      await delay(remainingMs);
    }
    state.userInterruptedAt = undefined;
  }

  if (state.hasActiveLowPriorityResponse && priority !== 'low') {
    const timeSinceLowPriority = state.lowPriorityResponseStartedAt
      ? Date.now() - state.lowPriorityResponseStartedAt
      : 0;
    log.debug(
      { sessionId, context, priority, timeSinceLowPriority },
      '🛑 [GATEWAY] Interrupting active low-priority response before new request'
    );
    try {
      session.interrupt();
      await delay(INTERRUPT_GRACE_PERIOD_MS);
    } catch (interruptErr) {
      log.debug(
        { error: String(interruptErr) },
        'Low-priority interrupt failed (non-critical, continuing anyway)'
      );
    }
    state.hasActiveLowPriorityResponse = false;
    state.lowPriorityResponseStartedAt = undefined;
  }
}

export async function runPreExecutionSafeguards(
  params: SafeguardParams
): Promise<GatewayResult | null> {
  const debounceBlocked = checkDebounceAndCooldown(params);
  if (debounceBlocked) return debounceBlocked;

  const { sessionId, state, context, priority, fallbackMessage, startTime } = params;
  if (!state.isReady) {
    log.debug(
      { sessionId, context, isReady: state.isReady },
      '⏳ [GATEWAY] Session not ready - queueing or rejecting'
    );
    if (priority === 'high') {
      const ready = await waitForSessionReady(sessionId, WAIT_FOR_READY_MS);
      if (!ready) {
        log.warn({ sessionId, context }, '❌ [GATEWAY] Session not ready after wait');
        const usedFallback = trySpeakFallback(sessionId, context, fallbackMessage);
        return {
          success: false,
          usedFallback,
          sessionNotReady: true,
          error: 'Session not ready',
          latencyMs: Date.now() - startTime,
        };
      }
    } else {
      state.stats.skippedCalls++;
      log.debug({ sessionId, context }, '⏭️ [GATEWAY] Skipping - session not ready');
      return {
        success: false,
        usedFallback: false,
        sessionNotReady: true,
        skipped: true,
        error: 'Session not ready (non-blocking skip)',
        latencyMs: Date.now() - startTime,
      };
    }
  }

  if (!isConnectionHealthy(sessionId) && priority === 'high') {
    log.warn(
      { sessionId, context },
      '🏥 [GATEWAY] Connection unhealthy - will attempt request anyway for high priority'
    );
  }

  const breakerBlocked = checkCircuitBreakerAndConcurrency(params);
  if (breakerBlocked) return breakerBlocked;

  await clearActiveResponses(params);
  return null;
}
