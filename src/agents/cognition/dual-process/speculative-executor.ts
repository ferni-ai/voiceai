/**
 * Runs the heartbeat thinker's lookups (HEARTBEAT_SPECULATIVE_THINKER) through the call's own
 * loaded tools, so a lookup made while the caller is still talking reads exactly what the
 * reply model's own call would: the same user (a no-memory call's throwaway subject included),
 * the same linked accounts, the same gates inside each tool. A tool this call has not loaded
 * (an account not linked) is skipped. Nothing runs while a crisis verdict is pending or once
 * one is decided, and the result is never logged.
 *
 * @module agents/cognition/dual-process/speculative-executor
 */
import { crisisDecidedOn, crisisVerdictPending } from '../../safety/crisis-gate-signal.js';
import type { SpeculativeToolExecutor } from './heartbeat-thinker.js';

/** Enough of a result to match and use; the model's own call gets the whole thing. */
const MAX_SUMMARY_CHARS = 4000;

interface LoadedTool {
  execute?: (args: Record<string, unknown>, opts: Record<string, unknown>) => Promise<unknown>;
}

export function callToolsExecutor(
  session: object,
  loadedTools: () => Record<string, unknown>
): SpeculativeToolExecutor {
  let seq = 0;
  return async (request, signal) => {
    if (signal.aborted || crisisDecidedOn(session) || crisisVerdictPending(session) !== null) {
      return null;
    }
    const tool = loadedTools()[request.toolName] as LoadedTool | undefined;
    if (typeof tool?.execute !== 'function') return null;
    const { userData } = session as { userData?: unknown };
    seq += 1;
    const out = await tool.execute(
      { ...request.args },
      {
        ctx: { userData, session },
        toolCallId: `heartbeat-${request.turnNumber}-${seq}`,
        abortSignal: signal,
      }
    );
    if (signal.aborted || out === undefined || out === null) return null;
    const text = typeof out === 'string' ? out : JSON.stringify(out);
    return {
      summary: text.slice(0, MAX_SUMMARY_CHARS),
      confidence: 1,
      provenanceRef: request.toolName,
    };
  };
}
