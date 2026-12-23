/**
 * A holding line ("Hang on, one sec.") on a slow tool the acknowledgement lists
 * leave silent: TOOL_HOLDING_LINE, off by default, read only with TOOL_ACK_CLIP
 * on (tool-ack-clip-wiring.ts), as it plays through that clip path and its gates.
 *
 * TOOL_ACK_CLIP and the in-stream lead-in (personas/tool-lead-in.ts) cover named
 * tools only; any other tool the caller asks for runs in silence until the answer
 * (tool turns p50 ~2.1 s on dev, 2026-12-18; #5571). This holds for such a tool
 * only when this worker has timed it running slow: the median of its last
 * `keepRuns` runs at or over `slowMs`, from at least `minRuns` runs. A fast tool,
 * or one not yet timed, stays silent, so the line never sits ahead of an answer
 * that was coming anyway. Never on a handoff, hang-up, crisis, game or unasked
 * memory tool (mayHold), never on a tool the caller did not ask for.
 *
 * The ledger is per worker, not per call: it holds tool names and run times only,
 * no caller data, and a worker serves many calls, so a tool is timed once for all.
 *
 * @module agents/integrations/tool-holding-line
 */

import { voice } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import { askedForTool, mayHold } from '../personas/tool-ack-clip-lines.js';
import { watchToolRuns } from '../shared/turn-receipt-tool-timing.js';

/** @internal Exported for tests: the slow-tool thresholds. */
export const HOLDING = { slowMs: 600, minRuns: 3, keepRuns: 5, maxTools: 200 } as const;

export interface ToolRunLedger {
  noteRun: (tool: string, ms: number) => void;
  runsSlow: (tool: string) => boolean;
}

/** @internal Exported for tests: a fresh ledger (the call path uses the worker one). */
export function createToolRunLedger(): ToolRunLedger {
  const runs = new Map<string, number[]>();
  return {
    noteRun(tool, ms) {
      const kept = runs.get(tool) ?? [];
      runs.delete(tool); // re-insert: the map's order is least recently run first
      kept.push(ms);
      if (kept.length > HOLDING.keepRuns) kept.shift();
      runs.set(tool, kept);
      if (runs.size > HOLDING.maxTools) runs.delete(runs.keys().next().value ?? '');
    },
    runsSlow(tool) {
      const kept = runs.get(tool);
      if (!kept || kept.length < HOLDING.minRuns) return false;
      const sorted = [...kept].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median =
        sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
      return median >= HOLDING.slowMs;
    },
  };
}

const workerLedger = createToolRunLedger();

export function toolHoldingLineOn(env: Env = process.env): boolean {
  return flagOn('TOOL_HOLDING_LINE', env);
}

/** A tool starting now gets a holding line (when the acknowledgement lists gave it none). */
export function holdingLineFor(
  tool: string,
  words: string,
  ledger: ToolRunLedger = workerLedger,
  env: Env = process.env
): boolean {
  return (
    toolHoldingLineOn(env) && askedForTool(words, env) && mayHold(tool) && ledger.runsSlow(tool)
  );
}

/** Time every tool the session's replies run, start to result, into the ledger. */
export function watchToolRunTimes(
  events: Pick<NodeJS.EventEmitter, 'on' | 'off'>,
  ledger: ToolRunLedger = workerLedger
): () => void {
  const started = new Map<string, { tool: string; at: number }>();
  const onRun = (callId: string, tool?: string): void => {
    if (tool !== undefined) {
      if (started.size >= HOLDING.keepRuns * 4) started.clear(); // results that never came
      started.set(callId, { tool, at: Date.now() });
      return;
    }
    const run = started.get(callId);
    if (!run) return;
    started.delete(callId);
    ledger.noteRun(run.tool, Date.now() - run.at);
  };
  const onSpeech = (ev: unknown): void =>
    watchToolRuns((ev as { speechHandle?: never } | undefined)?.speechHandle, onRun);
  events.on(voice.AgentSessionEventTypes.SpeechCreated, onSpeech);
  return () => {
    events.off(voice.AgentSessionEventTypes.SpeechCreated, onSpeech);
    started.clear();
  };
}
