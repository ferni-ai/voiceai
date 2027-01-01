/**
 * Direct semantic-routing tool execution bypass for the voice agent turn handler.
 * Extracted from turn-handler.ts to keep the main turn pipeline focused and under
 * single-responsibility module boundaries.
 *
 * @module agents/voice-agent/turn-direct-tool-bypass
 */

import type { PersonaConfig } from '../../personas/index.js';
import { diag } from '../../services/diagnostic-logger.js';
import { errorFields } from '../../utils/error-class.js';
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';

export interface DirectToolBypassInput {
  sessionId: string;
  userId?: string;
  userName?: string;
  userText: string;
  persona: Pick<PersonaConfig, 'id' | 'displayName'>;
  toolResult: {
    toolId: string;
    output?: string;
    speakableResponse?: string;
    success: boolean;
  };
  metrics: {
    confidence: number;
    matchPath: string;
    latencyMs: number;
    cacheHit?: boolean;
  };
  routingPath?:
    | 'semantic_auto_execute'
    | 'semantic_hint'
    | 'semantic_confirm'
    | 'semantic_conversation'
    | 'json_fallback'
    | 'disabled'
    | 'error';
  memoryRetrievalPromise: Promise<{ injections: Array<{ content: string }> } | null>;
  sendDataMessage: (type: string, payload: Record<string, unknown>) => Promise<void>;
}

/**
 * Execute the FTIS V2 / semantic-routing direct tool reply path using ephemeral
 * `generateReply` instructions (never stored in chat history).
 */
export async function executeDirectSemanticToolBypass(input: DirectToolBypassInput): Promise<void> {
  const {
    sessionId,
    userId,
    userName,
    userText,
    persona,
    toolResult,
    metrics,
    routingPath,
    memoryRetrievalPromise,
    sendDataMessage,
  } = input;

  diag.state('🎯 DIRECT TOOL: Using generateReply for natural response', {
    toolId: toolResult.toolId,
    confidence: metrics.confidence,
    matchPath: metrics.matchPath,
    latencyMs: metrics.latencyMs,
    cacheHit: metrics.cacheHit,
    routingPath,
  });

  if (userId) {
    fireAndForget(async () => {
      const { recordRoutingPathEvent } =
        await import('../../tools/semantic-router/integration/routing-observability.js');
      recordRoutingPathEvent(
        sessionId,
        userId,
        routingPath || 'semantic_auto_execute',
        toolResult.toolId,
        metrics.latencyMs
      );
    }, 'semantic-routing-observability');
  }

  try {
    await sendDataMessage('semantic_routing', {
      toolId: toolResult.toolId,
      confidence: metrics.confidence,
      bypassed_llm: true,
      routingPath,
    });
  } catch {
    // Non-critical
  }

  try {
    const { generateReplyBySessionId, TOOL_RESPONSE_TIMEOUT_MS } =
      await import('../shared/generate-reply-gateway.js');
    const { buildToolResponseInstructions } =
      await import('../processors/tool-routing-integration.js');

    let memoryContextStr: string | undefined;
    try {
      const memoryResult = await Promise.race([
        memoryRetrievalPromise,
        new Promise<null>((resolve) => {
          setTimeout(() => resolve(null), 100);
        }),
      ]);
      if (memoryResult?.injections?.[0]?.content) {
        memoryContextStr = memoryResult.injections[0].content;
        diag.debug('🧠 FTIS V2: Memory context retrieved for fast path', {
          hasMemory: true,
          memoryLength: memoryContextStr.length,
        });
      }
    } catch (memoryErr) {
      diag.debug('🧠 FTIS V2: Memory retrieval failed (non-fatal)', errorFields(memoryErr));
    }

    const instructions = buildToolResponseInstructions({
      toolId: toolResult.toolId,
      result: toolResult.output || toolResult.speakableResponse || 'Success',
      success: toolResult.success,
      personaId: persona.id,
      personaDisplayName: persona.displayName,
      userRequest: userText,
      userName,
      memoryContext: memoryContextStr,
    });

    diag.debug('🎯 DIRECT TOOL: Calling generateReplyBySessionId', {
      toolId: toolResult.toolId,
      instructionsLength: instructions.length,
    });

    const replyResult = await generateReplyBySessionId(sessionId, {
      instructions,
      context: `ftis-tool-${toolResult.toolId}`,
      priority: 'high',
      allowInterruptions: true,
      waitForPlayout: false,
      fallbackMessage: toolResult.speakableResponse || 'Done!',
      timeoutMs: TOOL_RESPONSE_TIMEOUT_MS,
    });

    if (!replyResult.success) {
      diag.warn('🎯 DIRECT TOOL: generateReply failed, fallback was used', {
        toolId: toolResult.toolId,
        usedFallback: replyResult.usedFallback,
      });
    }
  } catch (replyError) {
    diag.warn('🎯 DIRECT TOOL: generateReply threw, using coordinatedSay fallback', {
      toolId: toolResult.toolId,
      ...errorFields(replyError),
    });

    if (toolResult.speakableResponse) {
      const { coordinatedSay } = await import('../../speech/coordination/index.js');
      coordinatedSay(sessionId, toolResult.speakableResponse, {
        allowInterruptions: true,
      });
    }
  }

  if (userId) {
    fireAndForget(async () => {
      const { recordToolUsage } = await import('../../tools/semantic-router/learning/index.js');
      recordToolUsage(userId, toolResult.toolId);
    }, 'semantic-routing-tool-usage');
  }
}
