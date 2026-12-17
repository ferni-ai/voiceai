/**
 * Response Orchestrator
 *
 * Central controller for response generation that ensures:
 * 1. SDK and Ferni don't compete for response generation
 * 2. Clear ownership: SDK handles normal turns, Ferni handles proactive moments
 * 3. No duplicate or racing responses
 *
 * @module response-orchestrator
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  generateReply,
  type GatewayOptions,
  type GatewayResult,
} from './generate-reply-gateway.js';
import {
  canTriggerProactive,
  getOrCreateOrchestratorState,
  onGenerationStarted,
  onGenerationComplete,
  onAgentStateChanged,
  onUserSpeaking,
  getOrchestratorState,
  isSdkGenerating,
  isAgentSpeaking,
  cleanupSession,
  getStats,
} from './response-orchestrator-state.js';
import type { voice } from '@livekit/agents';

const log = createLogger({ module: 'ResponseOrchestrator' });

export {
  onGenerationStarted,
  onGenerationComplete,
  onAgentStateChanged,
  onUserSpeaking,
  canTriggerProactive,
  getOrchestratorState,
  isSdkGenerating,
  isAgentSpeaking,
  cleanupSession,
  getStats,
};

export interface ProactiveOptions extends Omit<GatewayOptions, 'instructions'> {
  /** Context for this proactive trigger (e.g., 'silence', 'check-in') */
  context: string;
  /** Instructions for the LLM */
  instructions: string;
}

/**
 * Trigger a proactive response if safe to do so.
 *
 * This is the ONLY way proactive systems should trigger responses.
 * It checks canTriggerProactive() and then uses the gateway.
 */
export async function triggerProactiveResponse(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: voice.AgentSession<any>,
  sessionId: string,
  options: ProactiveOptions
): Promise<GatewayResult & { skippedByOrchestrator?: boolean }> {
  if (!canTriggerProactive(sessionId)) {
    log.info(
      { sessionId, context: options.context },
      '⏭️ Proactive response skipped - SDK is active'
    );
    return {
      success: false,
      usedFallback: false,
      skipped: true,
      skippedByOrchestrator: true,
    };
  }

  const state = getOrCreateOrchestratorState(sessionId);
  state.lastProactiveAt = Date.now();
  state.proactiveCount++;

  log.info(
    { sessionId, context: options.context, proactiveCount: state.proactiveCount },
    '🚀 Triggering proactive response via orchestrator'
  );

  return generateReply(session, sessionId, {
    instructions: options.instructions,
    context: options.context,
    priority: options.priority || 'normal',
    allowInterruptions: options.allowInterruptions ?? true,
    waitForPlayout: options.waitForPlayout ?? false,
    fallbackMessage: options.fallbackMessage,
    timeoutMs: options.timeoutMs,
  });
}
