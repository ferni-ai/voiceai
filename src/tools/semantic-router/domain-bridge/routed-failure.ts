/**
 * A routed tool's own failure, read the way FTIS reads it (ROUTER_STRUCTURED_FAILURE, #4812).
 *
 * executeDomainTool speaks a tool's result without the model. A string is spoken as is; any other
 * result went through String(result) with success: true, so a structured failure
 * ({ success: false, error }, the ToolResult failure in tools/utils/tool-wrapper.ts) was spoken as
 * "[object Object]" and counted as done. With the flag on it is a failure in the tool's own words.
 */
import { flagOn } from '../../../config/env-flag.js';
import { ftisOutcome } from '../../intelligence/ftis-outcome.js';
import { isResultExempt } from '../../registry/index.js';
import type { ToolDefinition } from '../../registry/types.js';
import type { ToolExecutionResult } from '../types.js';

/** The failure to return for this result, or undefined to keep main's path. */
export function routedFailure(
  result: unknown,
  tool: ToolDefinition
): ToolExecutionResult | undefined {
  // Tools whose results are never changed (result-errors.ts) keep main's path.
  if (!flagOn('ROUTER_STRUCTURED_FAILURE') || isResultExempt(tool)) return undefined;
  const outcome = ftisOutcome(result);
  if (outcome.success) return undefined;
  return {
    success: false,
    error: outcome.error,
    naturalResponse: outcome.naturalResponse,
    speakImmediately: true,
    data: { result },
  };
}
