/**
 * The request's tools, cut to this turn's pick when tool retrieval is on, and
 * the taps on the reply and caption streams (barge-in echo guard, empty-response
 * watchdog). Split out of turn-request.ts, which uses them; no behaviour change.
 */

import type { llm } from '@livekit/agents';
import { TransformStream, type ReadableStream } from 'node:stream/web';

import { flagOn } from '../../config/env-flag.js';
import { staticCoreToolsEnabled } from '../../config/tool-config.js';
import { recordSpokenReplyAudit } from '../../services/safety/index.js';
import { getBargeInFastPath } from '../multi-agent/barge-in-fastpath.js';
import {
  getTurnToolRetrieval,
  latestUserText,
  toolRetrievalMode,
} from '../../tools/retrieval/turn-tool-retrieval.js';
import {
  signalToolCallRequested,
  signalToolNames,
} from '../voice-agent/empty-response-watchdog.js';
import { filterCaptionStream, type Caption } from './caption-filter.js';
import { tapSpokenBursts } from './vocal-bursts.js';

/** For toolsForTurn: this turn's topic tools go into its request (TOOLS_SAME_TURN). */
export { withSameTurnTools } from './same-turn-tools.js';

/** Live tool retrieval waits this long for the pick before falling back (see toolsForTurn). */
const LIVE_PICK_WAIT_MS = 150;

/**
 * Shadow mode only logs what would be picked (nothing awaited); live mode sends
 * core + recent + retrieved tools, waiting at most LIVE_PICK_WAIT_MS for the
 * pick, then using a close pick from this turn, and otherwise sending them all.
 * See tools/retrieval/turn-tool-retrieval.ts.
 */
export async function retrievedTools(
  session: object,
  chatCtx: llm.ChatContext,
  toolCtx: llm.ToolContext
): Promise<llm.ToolContext> {
  // TOOL_CORE_STATIC keeps one set per call: retrieval may only observe.
  const mode = staticCoreToolsEnabled() ? 'shadow' : toolRetrievalMode();
  if (toolRetrievalMode() === 'off') return toolCtx;
  const retrieval = getTurnToolRetrieval(session);
  if (!retrieval) return toolCtx; // the full catalog is only loaded with retrieval
  const text = latestUserText(chatCtx);
  if (!text) {
    // Greetings, check-ins, recovered turns: no words to retrieve for. In
    // live mode the agent may hold the whole catalog; don't send all of it.
    return mode === 'live' ? retrieval.withoutPick(toolCtx) : toolCtx;
  }
  if (mode === 'shadow') {
    retrieval.observe(text, toolCtx);
    return toolCtx;
  }
  return retrieval.selectLive(text, toolCtx, LIVE_PICK_WAIT_MS);
}

/**
 * The captions the app shows from a reply's transcription. Bursts are read first,
 * because the caption filter drops [laughter] (vocal-bursts.ts); the spoken text
 * then feeds the barge-in fast path.
 */
export function spokenCaptions(
  text: ReadableStream<Caption> | AsyncIterable<Caption>,
  session: object
): ReadableStream<Caption> {
  return tapSpokenText(filterCaptionStream(tapSpokenBursts(text, session)), session);
}

const sessionIdOf = (session: object): string | undefined =>
  (session as { userData?: { services?: { sessionId?: string } } }).userData?.services?.sessionId;

/** Captions, reporting what Ferni is saying to the barge-in echo guard and shadow relational audit. */
export function tapSpokenText(
  captions: ReadableStream<Caption>,
  session: object
): ReadableStream<Caption> {
  const fastPath = getBargeInFastPath(session);
  const auditOn = flagOn('LIVE_RELATIONAL_AUDIT');
  if (!fastPath && !auditOn) return captions;
  const spokenParts: string[] = [];
  return captions.pipeThrough(
    new TransformStream<Caption, Caption>({
      transform(chunk, controller) {
        const text = typeof chunk === 'string' ? chunk : chunk.text;
        fastPath?.onSpokenText(text);
        if (auditOn && text) spokenParts.push(text);
        controller.enqueue(chunk);
      },
      flush() {
        if (auditOn && spokenParts.length > 0) {
          // Caption chunks carry their own spacing; a ' ' join would double it at every chunk edge.
          recordSpokenReplyAudit(spokenParts.join(''), { sessionId: sessionIdOf(session) });
        }
      },
    })
  );
}

/**
 * The LLM reply, reporting its first tool call to the empty-response watchdog
 * so a tool lookup isn't mistaken for a turn with no reply (empty-response-watchdog.ts).
 */
export function tapToolCalls<T>(
  reply: ReadableStream<T> | null,
  session: object
): ReadableStream<T> | null {
  if (!reply) return reply;
  let signalled = false;
  const seen = new Set<string>();
  return reply.pipeThrough(
    new TransformStream<T, T>({
      transform(chunk, controller) {
        const names = toolCallNames(chunk);
        const fresh = names.filter((name) => !seen.has(name));
        fresh.forEach((name) => seen.add(name));
        if (names.length && !signalled) {
          signalled = true; // once per reply: the watchdogs hold their clocks on it
          signalToolCallRequested(session, names);
        } else if (fresh.length) {
          signalToolNames(session, fresh); // a later tool, e.g. endCall after a look-up
        }
        controller.enqueue(chunk);
      },
    })
  );
}

/** LiveKit runs only `function_call` entries (generation.js), so only those count. */
function toolCallNames(chunk: unknown): string[] {
  const calls = (chunk as { delta?: { toolCalls?: Array<{ type?: string; name?: string }> } })
    ?.delta?.toolCalls;
  return (calls ?? []).filter((c) => c.type === 'function_call').map((c) => c.name ?? '');
}

/**
 * TOOL_CORE_STATIC: tools findTools added to the agent mid-reply go into the
 * reply's own tool context, which the SDK runs the reply's next step against.
 */
export function withPinnedTools(toolCtx: llm.ToolContext, agent: object | undefined): void {
  const own = (agent as { toolCtx?: llm.ToolContext } | undefined)?.toolCtx?.functionTools;
  if (!own) return;
  const added = Object.entries(own)
    .filter(([name]) => !(name in toolCtx.functionTools))
    .map(([, tool]) => tool);
  if (added.length > 0) toolCtx.updateTools([...toolCtx.tools, ...added]);
}
