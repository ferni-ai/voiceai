/**
 * What a tool's own result means for FTIS direct execution (tool-executor.ts).
 *
 * A structured failure ({ success: false, error }, the ToolResult failure in
 * tools/utils/tool-wrapper.ts) is a failure, and it never bypasses the model. Before this, an
 * object result was read only for message/response/result/naturalResponse, so a failure without
 * one of those (setReminder's failed save) was spoken straight to the caller as "Done!".
 *
 * What happens next: both callers of runFTISRouting (turn-processor/process-turn.ts and
 * voice-agent/transcript-handler.ts) speak a direct result only when bypassLLM is true and there
 * is a tool result, so a failure says nothing here and the turn goes to the model as usual. The
 * FTIS error itself is not passed to the model. If the model calls the tool again, that call's
 * structured failure reaches it through the normal tool-result path (TOOL_RESULT_ERRORS, action
 * claims, the handoff desk).
 */

interface FtisOutcome {
  success: boolean;
  /** What the caller hears when the model is bypassed; on a failure, the tool's own words. */
  naturalResponse: string;
  error?: string;
  /** True only for a result that did what was asked. */
  bypassLLM: boolean;
}

/** The fallback when a tool's failure carries no words of its own. */
const FTIS_FAILED_WITHOUT_WORDS = "That didn't go through.";

const words = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

export function ftisOutcome(result: unknown): FtisOutcome {
  const r =
    result !== null && typeof result === 'object' ? (result as Record<string, unknown>) : undefined;
  if (r?.success === false) {
    const error = words(r.error) ?? words(r.message) ?? FTIS_FAILED_WITHOUT_WORDS;
    return { success: false, naturalResponse: error, error, bypassLLM: false };
  }
  // Unchanged for everything else: the tool's text, or its first spoken field, else "Done!".
  const said =
    typeof result === 'string'
      ? result
      : ((r?.message || r?.response || r?.result || r?.naturalResponse) as string | undefined);
  return { success: true, naturalResponse: said || 'Done!', bypassLLM: true };
}
