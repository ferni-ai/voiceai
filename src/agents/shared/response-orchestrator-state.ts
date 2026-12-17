/**
 * Response Orchestrator Session State
 *
 * Leaf state module for tracking SDK generation and speaking state per session.
 * Split from response-orchestrator.ts so generate-reply-gateway.ts can notify
 * generation start/completion without a static import cycle.
 *
 * @module agents/shared/response-orchestrator-state
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'ResponseOrchestrator' });

export interface SessionOrchestratorState {
  /** True if SDK is currently generating a response (generation_created fired) */
  sdkGenerating: boolean;
  /** Timestamp when SDK generation started */
  sdkGenerationStartedAt?: number;
  /** Response ID from generation_created event */
  currentResponseId?: string;
  /** True if agent is currently speaking (from AgentStateChanged) */
  agentSpeaking: boolean;
  /** Timestamp when agent started speaking */
  agentSpeakingStartedAt?: number;
  /** Last time a proactive response was triggered */
  lastProactiveAt?: number;
  /** Count of proactive responses triggered this session */
  proactiveCount: number;
}

const sessionStates = new Map<string, SessionOrchestratorState>();

export function getOrCreateOrchestratorState(sessionId: string): SessionOrchestratorState {
  let state = sessionStates.get(sessionId);
  if (!state) {
    state = {
      sdkGenerating: false,
      agentSpeaking: false,
      proactiveCount: 0,
    };
    sessionStates.set(sessionId, state);
  }
  return state;
}

/**
 * Call when SDK emits generation_created event.
 * This indicates the SDK (OpenAI/Gemini) is handling a response.
 */
export function onGenerationStarted(sessionId: string, responseId?: string): void {
  const state = getOrCreateOrchestratorState(sessionId);
  state.sdkGenerating = true;
  state.sdkGenerationStartedAt = Date.now();
  state.currentResponseId = responseId;

  log.debug({ sessionId, responseId }, '📡 SDK generation started - orchestrator tracking');
}

/**
 * Call when generation completes (all audio played, response done).
 * This can be triggered by AgentStateChanged to 'idle' or response completion.
 */
export function onGenerationComplete(sessionId: string): void {
  const state = sessionStates.get(sessionId);
  if (!state) return;

  const duration = state.sdkGenerationStartedAt
    ? Date.now() - state.sdkGenerationStartedAt
    : undefined;

  state.sdkGenerating = false;
  state.sdkGenerationStartedAt = undefined;
  state.currentResponseId = undefined;

  log.debug(
    { sessionId, durationMs: duration },
    '✅ SDK generation complete - orchestrator cleared'
  );
}

/**
 * Call when agent state changes (from AgentStateChanged event).
 */
export function onAgentStateChanged(
  sessionId: string,
  newState: 'speaking' | 'listening' | 'thinking' | 'initializing'
): void {
  const state = getOrCreateOrchestratorState(sessionId);

  if (newState === 'speaking') {
    state.agentSpeaking = true;
    state.agentSpeakingStartedAt = Date.now();
  } else if (state.agentSpeaking) {
    state.agentSpeaking = false;
    state.agentSpeakingStartedAt = undefined;

    if (state.sdkGenerating) {
      onGenerationComplete(sessionId);
    }
  }
}

/**
 * Call when user starts speaking (interruption).
 * Clears SDK generation state since the user is taking over.
 */
export function onUserSpeaking(sessionId: string): void {
  const state = sessionStates.get(sessionId);
  if (!state) return;

  if (state.sdkGenerating || state.agentSpeaking) {
    log.debug(
      { sessionId, wasGenerating: state.sdkGenerating, wasSpeaking: state.agentSpeaking },
      '🙋 User speaking - clearing SDK generation state'
    );
  }

  state.sdkGenerating = false;
  state.sdkGenerationStartedAt = undefined;
  state.currentResponseId = undefined;
  state.agentSpeaking = false;
  state.agentSpeakingStartedAt = undefined;
}

/**
 * Check if it's safe to trigger a proactive response.
 */
export function canTriggerProactive(sessionId: string): boolean {
  const state = sessionStates.get(sessionId);
  if (!state) {
    return true;
  }

  if (state.sdkGenerating) {
    log.debug(
      {
        sessionId,
        generatingFor: state.sdkGenerationStartedAt ? Date.now() - state.sdkGenerationStartedAt : 0,
      },
      '🚫 Cannot trigger proactive - SDK is generating'
    );
    return false;
  }

  if (state.agentSpeaking) {
    log.debug(
      {
        sessionId,
        speakingFor: state.agentSpeakingStartedAt ? Date.now() - state.agentSpeakingStartedAt : 0,
      },
      '🚫 Cannot trigger proactive - agent is speaking'
    );
    return false;
  }

  return true;
}

/**
 * Get orchestrator state for a session (for debugging/observability).
 */
export function getOrchestratorState(sessionId: string): SessionOrchestratorState | undefined {
  return sessionStates.get(sessionId);
}

/**
 * Check if SDK is currently generating for a session.
 */
export function isSdkGenerating(sessionId: string): boolean {
  return sessionStates.get(sessionId)?.sdkGenerating ?? false;
}

/**
 * Check if agent is currently speaking for a session.
 */
export function isAgentSpeaking(sessionId: string): boolean {
  return sessionStates.get(sessionId)?.agentSpeaking ?? false;
}

/**
 * Clean up orchestrator state for a session.
 * Call when session ends.
 */
export function cleanupSession(sessionId: string): void {
  sessionStates.delete(sessionId);
  log.debug({ sessionId }, '🧹 Orchestrator session cleaned up');
}

/**
 * Get statistics for all active sessions.
 */
export function getStats(): {
  activeSessions: number;
  sessionsGenerating: number;
  sessionsSpeaking: number;
} {
  let generating = 0;
  let speaking = 0;

  for (const state of sessionStates.values()) {
    if (state.sdkGenerating) generating++;
    if (state.agentSpeaking) speaking++;
  }

  return {
    activeSessions: sessionStates.size,
    sessionsGenerating: generating,
    sessionsSpeaking: speaking,
  };
}
