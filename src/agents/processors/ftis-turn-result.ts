/**
 * What FTIS direct execution hands the turn (runFTISRouting).
 *
 * A working tool's words bypass the model, as before. A failing safety tool's own words (its
 * fallback, 988 line kept; CRISIS_TOOL_TYPED_FAILURE on, #4744) are spoken the same way, with
 * success false and no error: convertToSemanticRoutingResult reads an error as "not routed", and
 * the turn would go to the model without them. Any other failure goes to the model with its error.
 */
import { safetyFailureWords } from '../../services/safety/index.js';
import type { FTISRoutingResult } from './tool-routing-integration.js';

/** The fields of an FTIS direct execution (tool-executor.ts) the turn reads. */
interface DirectExecution {
  success: boolean;
  toolId: string;
  naturalResponse: string;
  rawResult?: unknown;
  error?: string;
  bypassLLM: boolean;
}

export function ftisTurnResult(
  exec: DirectExecution
): Pick<FTISRoutingResult, 'bypassLLM' | 'toolResult' | 'error'> {
  const spoken = exec.success ? exec.naturalResponse : safetyFailureWords(exec.rawResult);
  if (spoken === undefined) {
    return { bypassLLM: exec.bypassLLM, toolResult: undefined, error: exec.error };
  }
  return {
    bypassLLM: exec.bypassLLM || !exec.success,
    toolResult: {
      toolId: exec.toolId,
      output: spoken,
      success: exec.success,
      speakableResponse: spoken,
    },
    error: undefined,
  };
}
