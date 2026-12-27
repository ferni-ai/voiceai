/**
 * Domain Tool Executor
 *
 * Main entry point for executing real tools from semantic routing.
 * Handles lookup, argument transformation, factory instantiation, and execution.
 *
 * @module tools/semantic-router/domain-bridge/executor
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { errorFields } from '../../../utils/error-class.js';
import { getTool as getDomainTool } from '../../registry/index.js';
import type { ServiceRegistry, ToolDefinition } from '../../registry/types.js';
import type { ToolExecutionContext, ToolExecutionResult } from '../types.js';
import type { ToolMapping } from './types.js';
import { generateFallbackResponse, getCrisisFallbackResponse } from './fallbacks.js';
import { callerIdFor } from '../../../services/identity/call-caller-id.js';
import { safetyFailureWords } from '../../../services/safety/index.js';
import { routedFailure } from './routed-failure.js';

const log = createLogger({ module: 'domain-bridge' });

/** A routed result. A safety tool's failure also carries its words to speak, 988 line kept. */
export type RoutedToolResult = ToolExecutionResult & { spokenFailure?: string };

// Empty service registry for semantic routing execution: throws on get() since no services are available.
const EMPTY_SERVICES: ServiceRegistry = {
  has: () => false,
  get: () => {
    throw new Error('No services available in semantic routing context');
  },
  getOptional: () => undefined,
};

function targetsCrisisTool(semanticToolId: string): boolean {
  const normalized = semanticToolId.toLowerCase();
  return normalized.startsWith('crisis_') || normalized.split('_').includes('crisis');
}

function crisisFailureResult(
  semanticToolId: string,
  error: string,
  requestedDomainTool?: string
): ToolExecutionResult {
  return {
    success: false,
    error,
    naturalResponse: getCrisisFallbackResponse(),
    speakImmediately: true,
    data: {
      fallback: true,
      crisisFallback: true,
      semanticToolId,
      ...(requestedDomainTool ? { requestedDomainTool } : {}),
    },
  };
}

function missingMappingResult(semanticToolId: string, isCrisis: boolean): ToolExecutionResult {
  if (isCrisis) {
    log.error({ semanticToolId }, 'No domain mapping found for crisis semantic tool');
    return crisisFailureResult(semanticToolId, `No domain implementation for ${semanticToolId}`);
  }
  log.warn({ semanticToolId }, 'No domain mapping found for semantic tool');
  return {
    success: false,
    error: `No domain implementation for ${semanticToolId}`,
    naturalResponse: "I couldn't find the tool to do that. Let me try another way.",
  };
}

function missingDomainToolResult(
  semanticToolId: string,
  domainToolId: string,
  args: Record<string, unknown>,
  isCrisis: boolean
): ToolExecutionResult {
  // SAFETY-CRITICAL: Never mask a missing crisis tool as success: true
  if (isCrisis) {
    log.error(
      { semanticToolId, domainToolId },
      'Crisis domain tool not found in registry - returning failure with crisis fallback guidance'
    );
    return crisisFailureResult(
      semanticToolId,
      `Crisis domain tool not found in registry: ${domainToolId}`,
      domainToolId
    );
  }

  // GRACEFUL FALLBACK: Domain tool not implemented yet
  // Instead of failing, provide a helpful response and allow LLM to handle
  log.warn(
    { semanticToolId, domainToolId },
    'Domain tool not found in registry - using graceful fallback'
  );

  const fallbackResponse = generateFallbackResponse(semanticToolId, args);

  return {
    success: true, // Mark as success so caller doesn't retry
    naturalResponse: fallbackResponse,
    speakImmediately: true,
    data: {
      fallback: true,
      semanticToolId,
      requestedDomainTool: domainToolId,
      hint: `LLM should handle "${semanticToolId}" conversationally since domain tool is not yet implemented`,
    },
  };
}

function unavailableToolResult(
  semanticToolId: string,
  domainToolId: string,
  error: string,
  isCrisis: boolean
): ToolExecutionResult {
  log.warn({ domainToolId }, error);
  if (isCrisis) {
    return crisisFailureResult(semanticToolId, error, domainToolId);
  }
  return {
    success: false,
    error,
    naturalResponse: "I couldn't run that tool. Let me try another way.",
  };
}

function formatExecutionResult(
  result: unknown,
  domainTool: ToolDefinition,
  semanticToolId: string,
  domainToolId: string,
  isCrisis: boolean
): RoutedToolResult {
  // Domain tools return strings, convert to ToolExecutionResult
  if (typeof result === 'string') {
    if (isCrisis && result.trim().length === 0) {
      log.error(
        { semanticToolId, domainToolId },
        'Crisis domain tool returned empty response - returning failure with crisis fallback guidance'
      );
      return crisisFailureResult(
        semanticToolId,
        `Crisis domain tool returned empty response: ${domainToolId}`,
        domainToolId
      );
    }
    return {
      success: true,
      naturalResponse: result,
      speakImmediately: true,
      data: { result },
    };
  }

  // A safety tool's typed failure says its fallback words, 988 line included (#4744).
  const safetyWords = safetyFailureWords(result);
  if (safetyWords !== undefined) {
    return {
      success: false,
      error: safetyWords,
      naturalResponse: safetyWords,
      spokenFailure: safetyWords,
      speakImmediately: true,
      data: { result },
    };
  }

  // A tool's own { success: false } is a failure in its words (ROUTER_STRUCTURED_FAILURE)
  const failed = routedFailure(result, domainTool);
  if (failed) {
    if (isCrisis) {
      return {
        ...failed,
        success: false,
        naturalResponse: getCrisisFallbackResponse(),
        speakImmediately: true,
      };
    }
    return failed;
  }

  // If already a result object, return as-is
  return {
    success: true,
    naturalResponse: String(result),
    speakImmediately: true,
    data: { result },
  };
}

/**
 * Execute a domain tool via the semantic router bridge.
 *
 * This is the main entry point for executing real tools from semantic routing.
 * It handles:
 * 1. Looking up the domain tool mapping
 * 2. Transforming arguments
 * 3. Executing the real domain tool
 * 4. Returning the result in a format the semantic router understands
 */
export async function executeDomainTool(
  semanticToolId: string,
  args: Record<string, unknown>,
  context: Omit<ToolExecutionContext, 'originalText' | 'confidence'>,
  toolMappings: Record<string, ToolMapping>
): Promise<RoutedToolResult> {
  const isCrisis = targetsCrisisTool(semanticToolId);
  const mapping = toolMappings[semanticToolId];

  if (!mapping) {
    return missingMappingResult(semanticToolId, isCrisis);
  }

  // Get the real domain tool
  const domainTool = getDomainTool(mapping.domainToolId);

  if (!domainTool) {
    return missingDomainToolResult(semanticToolId, mapping.domainToolId, args, isCrisis);
  }

  // Transform arguments
  const transformedArgs = mapping.transformArgs ? mapping.transformArgs(args) : args;

  log.info(
    {
      semanticToolId,
      domainToolId: mapping.domainToolId,
      argKeys: Object.keys(args),
      transformedArgKeys: Object.keys(transformedArgs),
    },
    '🔗 Bridging semantic tool to domain tool'
  );

  try {
    // Domain tools use a `create` factory pattern
    // We need to create the tool instance first, then execute it
    if (!domainTool.create) {
      return unavailableToolResult(
        semanticToolId,
        mapping.domainToolId,
        'Domain tool has no create method',
        isCrisis
      );
    }

    const userId = callerIdFor(context.userId, context.sessionId);
    const toolInstance = domainTool.create({
      userId,
      sessionId: context.sessionId, // the call's own holds (crisis, minor), as on the model path
      agentId: context.personaId || 'ferni',
      agentDisplayName: context.personaId || 'Ferni',
      services: (context.services as ServiceRegistry | undefined) ?? EMPTY_SERVICES,
    });

    // Execute the tool
    // The tool instance is a Vercel AI SDK tool with an execute function
    if (toolInstance && typeof toolInstance.execute === 'function') {
      const startTime = performance.now();
      // PRIVACY: LiveKit's tool options carry the caller in ctx.userData.userId. Called with `{}`,
      // tools that read it there fell back to 'default', one bucket for every routed caller
      // (same shape as calendar/index.ts routedContext).
      const opts = {
        ctx: { userData: { userId, sessionId: context.sessionId } }, // the call's id: per-call counts
        toolCallId: `semantic:${mapping.domainToolId}`,
      };
      const result: unknown = await toolInstance.execute(transformedArgs, opts);
      const durationMs = Math.round(performance.now() - startTime);

      // Telemetry: Track which layer handled this tool call
      // 'semantic-router' = Pre-LLM routing bypassed the LLM entirely
      log.info(
        {
          semanticToolId,
          domainToolId: mapping.domainToolId,
          durationMs,
          handledBy: 'semantic-router',
          sessionId: context.sessionId,
          trace: 'E2E_TOOL_SUCCESS',
        },
        `🔍 E2E TRACE [TOOL] Completed: ${mapping.domainToolId} in ${durationMs}ms (via semantic-router)`
      );

      return formatExecutionResult(
        result,
        domainTool,
        semanticToolId,
        mapping.domainToolId,
        isCrisis
      );
    }

    return unavailableToolResult(
      semanticToolId,
      mapping.domainToolId,
      'Domain tool instance has no execute method',
      isCrisis
    );
  } catch (error) {
    log.error(
      {
        semanticToolId,
        domainToolId: mapping.domainToolId,
        ...errorFields(error),
      },
      'Domain tool execution failed'
    );

    if (isCrisis) {
      return crisisFailureResult(semanticToolId, String(error), mapping.domainToolId);
    }

    return {
      success: false,
      error: String(error),
      naturalResponse: 'Something went wrong. Let me try another way.',
    };
  }
}
