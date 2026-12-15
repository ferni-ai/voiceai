/**
 * ASYNC_TOOLS (#4666): slow write tools that don't hold the turn. This is the policy side;
 * the SDK side (its async toolset) is an adapter the caller passes in (#1673:
 * agents/model-provider/async-write-toolset.ts).
 *
 * Spotify playback and a calendar create can take seconds. With the flag on they run from
 * a session-level async toolset:
 *   - a short ack ("on it") is the tool's first output, so the turn returns at once;
 *   - a filler is spoken only while the write is still waiting, never after the result;
 *   - the result is a fresh reply the SDK holds until the caller is quiet;
 *   - an identical call (same tool, same normalised arguments) while one is in flight
 *     gets "still working on that" and starts no second write.
 *
 * The toolset sits on the SESSION, not on a persona: a session toolset delivers its
 * result to whoever is the current agent, so a result that lands after a handoff is
 * spoken by the new persona. A persona's own toolset is drained on handoff instead.
 * Because two tools with one name make the SDK throw, a persona never carries a tool
 * the session toolset holds (withoutAsyncHeld, from PersonaVoiceAgent.toolCtx).
 *
 * Success and failure are mapped here until the tool-status contract (#4661) lands:
 * "done" only on the tool's own success words; a throw, a non-text result or any
 * other text is "not_done", so a failure is never spoken as done. On a call with
 * crisis risk the filler is not played and the late result is not spoken at all. Risk is
 * read from the call's crisis state (no classifier read) when the write settles, again when
 * the caller is quiet (the moment the SDK would ask for the announce), and once more inside
 * the reply itself (lateResultHeld, from llmNode). A held outcome is still recorded. The
 * late reply goes to the model with no tools (lateNoTools, from llmNode).
 *
 * @module tools/execution/async-write-port
 */

import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import { crisisRiskThisCall } from '../../services/safety/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'async-write-port' });

/** The id of the session toolset; persona tool lists are read against it. */
const ASYNC_TOOLSET_ID = 'async-write-tools';

const PLAYING = /\b(?:[Nn]ow playing|[Pp]laying(?: a preview of)?|[Hh]ere's(?: a preview of)?) "/;
const SAVED = /^(?:Saved |Added "|I saved that to Ferni's own list only)/;

/** The slow writes that run async, each with the words that mean it worked. */
const ASYNC_WRITE_TOOLS: Readonly<Record<string, (said: string) => boolean>> = {
  playMusic: (said) => PLAYING.test(said),
  createCalendarEvent: (said) => SAVED.test(said),
};

const ACK = 'on it';
const STILL_WORKING =
  'Still working on that one. Tell the caller so in a few words; do not start it again.';
const FILLER = 'Still on it.';
const FILLER_DELAY_MS = 4000;
const NOT_DONE_DETAIL = 'It did not go through.';

const REPLY =
  'Results arrived from background tool calls (call_ids: {callIds}). Each has a status. ' +
  'done: tell the caller it is done, in a few words. not_done: say plainly it did not ' +
  'happen, using its detail; never say it is done. Do not repeat what you already said.';

/** A settled write as the model reads it. */
interface AsyncOutcome {
  status: 'done' | 'not_done';
  detail: string;
}

/** What the tool returns: the outcome, "still working" for a repeat, or null (say nothing). */
type AsyncWriteResult = AsyncOutcome | string | null;

/** One run of a slow write, as the SDK adapter hands it over. */
interface AsyncWriteRun {
  name: string;
  args: unknown;
  /** The call's session data (its session id is read for the crisis check). */
  userData: unknown;
  /** Send the tool's first output, so the turn returns. */
  ack: (text: string) => Promise<void>;
  /** Run `work`; once it has waited `delayMs`, say what `filler()` returns (null: nothing). */
  whileWaiting: (
    filler: () => string | null,
    delayMs: number,
    work: () => Promise<PromiseSettledResult<unknown>>
  ) => Promise<PromiseSettledResult<unknown>>;
  /** The original tool's own run. */
  write: () => Promise<unknown>;
  /** Resolves when the caller is quiet: the wait the SDK makes before asking for the reply. */
  quiet: () => Promise<void>;
  /** Record a held outcome in the call's history and the persona's context, with no reply. */
  keep: (outcome: AsyncOutcome) => Promise<void>;
}

/** What a session toolset needs from the SDK side. */
export interface AsyncToolsetSpec {
  id: string;
  /** The call's tools, by name; the adapter takes the named ones that are function tools. */
  tools: Readonly<Record<string, unknown>>;
  names: readonly string[];
  /** The instruction the late reply is generated with. */
  replyTemplate: string;
  run: (run: AsyncWriteRun) => Promise<AsyncWriteResult>;
}

/** The SDK side: builds the session entry, or null when none of the named tools are there. */
export interface AsyncWriteAdapter<Entry> {
  toolset: (spec: AsyncToolsetSpec) => Entry | null;
}

/** A settled write as the model reads it: done only on the tool's own success words. */
function outcomeOf(name: string, settled: PromiseSettledResult<unknown>): AsyncOutcome {
  if (settled.status === 'rejected' || typeof settled.value !== 'string') {
    return { status: 'not_done', detail: NOT_DONE_DETAIL };
  }
  const worked = ASYNC_WRITE_TOOLS[name]?.(settled.value) ?? false;
  return { status: worked ? 'done' : 'not_done', detail: settled.value };
}

/** Arguments compared the way a caller repeats them: key order, case and spacing ignored. */
function normalisedArgs(value: unknown): string {
  if (typeof value === 'string') return value.trim().replace(/\s+/g, ' ').toLowerCase();
  if (Array.isArray(value)) return `[${value.map(normalisedArgs).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${k}:${normalisedArgs(v)}`).join(',')}}`;
  }
  return String(value);
}

/** Crisis risk on this call (patterns, a confirmed read, or a read still in flight). */
function crisisOnCall(userData: unknown): boolean {
  if (typeof userData !== 'object' || userData === null || !('services' in userData)) return false;
  const { services } = userData;
  if (typeof services !== 'object' || services === null || !('sessionId' in services)) return false;
  const { sessionId } = services;
  return typeof sessionId === 'string' && sessionId !== '' && crisisRiskThisCall(sessionId);
}

/** One session's runner: ack first, filler while waiting, the mapped result after. */
function writeRunner(): (run: AsyncWriteRun) => Promise<AsyncWriteResult> {
  const inFlight = new Set<string>();
  return async (run) => {
    const key = `${run.name}:${normalisedArgs(run.args)}`;
    if (inFlight.has(key)) return STILL_WORKING; // no second write
    inFlight.add(key);
    try {
      await run.ack(ACK);
      // The filler is spoken with session.say, which skips the reply gate, so a call with
      // crisis risk gets no filler at all.
      const filler = (): string | null => (crisisOnCall(run.userData) ? null : FILLER);
      const settled = await run.whileWaiting(filler, FILLER_DELAY_MS, async () => {
        const [result] = await Promise.allSettled([run.write()]);
        return result;
      });
      const outcome = outcomeOf(run.name, settled);
      inFlight.delete(key); // the write is over: an identical call from here is a new write
      // The SDK holds a result until the caller is quiet, then asks for the announce. Wait for
      // that quiet here and read the call's crisis state again: risk can be noted meanwhile.
      const stage = crisisOnCall(run.userData) ? 'settle' : 'quiet';
      if (stage === 'quiet') await run.quiet();
      if (crisisOnCall(run.userData)) {
        // The write is done either way; only its line is dropped. Nothing reaches
        // generateReply, so the caller's line gets no second crisis read.
        log.info(
          { tool: run.name, status: outcome.status, stage },
          'ASYNC_TOOL_RESULT_HELD_CRISIS'
        );
        await run.keep(outcome);
        return null; // the SDK speaks nothing for a null result
      }
      log.info({ tool: run.name, status: outcome.status }, 'ASYNC_TOOL_RESULT');
      return outcome;
    } finally {
      inFlight.delete(key);
    }
  };
}

/** REPLY up to its call ids: the late-result reply is the only request asked with it. */
const REPLY_OPENING = REPLY.slice(0, REPLY.indexOf('{callIds}'));

/** The instructions message (system or developer) of a request for the late-result reply. */
function asksLateResult(item: unknown): boolean {
  if (typeof item !== 'object' || item === null || !('role' in item) || !('content' in item)) {
    return false;
  }
  if ((item.role !== 'system' && item.role !== 'developer') || !Array.isArray(item.content)) {
    return false;
  }
  return item.content.some(
    (part: unknown) => typeof part === 'string' && part.includes(REPLY_OPENING)
  );
}

/**
 * The last check, inside the reply: the runner reads crisis state at quiet, but the SDK asks
 * for the announce a few steps after that. A request carrying REPLY on a call with crisis
 * risk by then gets no reply (llmNode returns an empty one, so the crisis gate never sees it
 * and no crisis script is repeated). The outcome stays in the history, where the SDK put
 * it. Crisis state only; the caller's line gets no second classifier read.
 */
export function lateResultHeld(
  request: { readonly items: readonly unknown[] },
  userData: unknown,
  env: Env = process.env
): boolean {
  if (!flagOn('ASYNC_TOOLS', env) || !request.items.some(asksLateResult)) return false;
  if (!crisisOnCall(userData)) return false;
  log.info({ stage: 'delivery' }, 'ASYNC_TOOL_RESULT_HELD_CRISIS');
  return true;
}

/**
 * The model settings for a request: the late-result reply gets no tools, whatever the SDK
 * asked with. @livekit/agents 1.11 asks for that reply with no tool choice
 * (voice/tool_executor.js), so the guarantee lives here, in llmNode, not in the SDK.
 */
export function lateNoTools<S extends { toolChoice?: unknown }>(
  request: { readonly items: readonly unknown[] },
  settings: S,
  env: Env = process.env
): S {
  if (!flagOn('ASYNC_TOOLS', env) || !request.items.some(asksLateResult)) return settings;
  return { ...settings, toolChoice: 'none' };
}

/** AgentSession options carrying the async toolset `adapter` builds; empty with the flag off. */
export function asyncSessionOptions<Entry>(
  adapter: AsyncWriteAdapter<Entry>,
  tools: Readonly<Record<string, unknown>>,
  env: Env = process.env
): { tools?: Entry[] } {
  if (!flagOn('ASYNC_TOOLS', env)) return {};
  const entry = adapter.toolset({
    id: ASYNC_TOOLSET_ID,
    tools,
    names: Object.keys(ASYNC_WRITE_TOOLS),
    replyTemplate: REPLY,
    run: writeRunner(),
  });
  return entry === null ? {} : { tools: [entry] };
}

/** A function tool's name: it has an id and runs (toolsets and provider tools don't run). */
function functionToolName(entry: unknown): string | undefined {
  if (typeof entry !== 'object' || entry === null) return undefined;
  if (!('id' in entry) || !('execute' in entry) || typeof entry.execute !== 'function') {
    return undefined;
  }
  return typeof entry.id === 'string' ? entry.id : undefined;
}

/** The parts of a tool list read and rebuilt here; the SDK's ToolContext has them. */
export interface AsyncToolList<T> {
  readonly tools: readonly T[];
  copy: () => this;
  updateTools: (tools: readonly T[]) => void;
}

/** The parts of the session's tool list read here. */
interface SessionToolsets {
  readonly toolsets: ReadonlyArray<{ readonly id: string; readonly tools: readonly unknown[] }>;
}

/** A persona's tools without the ones the session toolset holds (a duplicate name throws). */
export function withoutAsyncHeld<T, C extends AsyncToolList<T>>(
  own: C & { readonly tools: readonly T[] },
  session: () => { toolCtx: SessionToolsets }
): C {
  let held: Set<string>;
  try {
    held = new Set(
      session()
        .toolCtx.toolsets.filter((set) => set.id === ASYNC_TOOLSET_ID)
        .flatMap((set) => set.tools.map(functionToolName))
        .filter((name): name is string => name !== undefined)
    );
  } catch {
    return own; // not running yet: nothing is merged with the session's tools
  }
  if (held.size === 0) return own;
  const next = own.copy();
  next.updateTools(own.tools.filter((t) => !held.has(functionToolName(t) ?? '')));
  return next;
}
