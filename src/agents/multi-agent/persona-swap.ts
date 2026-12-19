/**
 * Single-session handoffs: a handoff swaps the persona's Agent inside the call's one
 * AgentSession instead of closing that session and starting another.
 *
 * Closing a session from inside its own handoff tool call never finishes: the close
 * waits for the session's speech, which waits for the tool, which waits for the switch.
 * Our 3s timeout gave up, the SDK kept the room's `lk.agent.session` handler (it's only
 * released at the end of a completed close), and the next persona's session could not
 * start. No voice handoff could succeed on a live call (dev, 2026-10-10 15:12Z).
 *
 * On by default; MULTI_AGENT_SINGLE_SESSION=off goes back to a session per persona.
 */
import { llm, type voice } from '@livekit/agents';
import type { UserData } from '../shared/types.js';
import { flagOn, type Env } from '../../config/env-flag.js';
import { personaName, saidBy, splitSaidBy } from '../personas/said-by.js';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger, getLogger } from '../../utils/safe-logger.js';

const log = getLogger();
const swapLog = createLogger({ module: 'PersonaSwap' });

const HANDOFF_TOOL_RE = /^(?:handoff|transfer|switchPersona|requestHandoff)/i;
const PENDING_CONFIRM_OUTPUT_RE =
  /\b(?:waiting on (?:their|your )?(?:yes|confirmation)|say yes to confirm|confirm before|read[- ]?back|nothing was (?:sent|dialed|posted):[^\n]*confirm)\b/i;

export function singleSessionHandoffs(): boolean {
  return flagOn('MULTI_AGENT_SINGLE_SESSION');
}

/**
 * Extracts in-flight function calls (no matching function_call_output yet,
 * excluding handoff tools) and live pending confirmation tool call/output pairs
 * so they survive persona swaps intact (100% preservation when SILENT_WHISPER_BUS=on).
 */
function extractPreservedToolItems(
  items: readonly llm.ChatItem[],
  livePendingCallId?: string
): {
  readonly items: llm.ChatItem[];
  readonly inFlightCount: number;
  readonly pendingConfirmCount: number;
} {
  const completedCallIds = new Set<string>();
  const pendingCallIds = new Set<string>();
  if (livePendingCallId) pendingCallIds.add(livePendingCallId);

  for (const item of items) {
    if (item.type === 'function_call_output') {
      completedCallIds.add(item.callId);
      if (typeof item.output === 'string' && PENDING_CONFIRM_OUTPUT_RE.test(item.output)) {
        pendingCallIds.add(item.callId);
      }
    }
  }

  const preserved: llm.ChatItem[] = [];
  let inFlightCount = 0;
  let pendingConfirmCount = 0;

  for (const item of items) {
    if (item.type === 'function_call') {
      if (HANDOFF_TOOL_RE.test(item.name)) continue;
      const isInFlight = !completedCallIds.has(item.callId);
      const isPendingConfirm = pendingCallIds.has(item.callId);
      if (isInFlight) {
        preserved.push(item);
        inFlightCount++;
      } else if (isPendingConfirm) {
        preserved.push(item);
        pendingConfirmCount++;
      }
      continue;
    }
    if (item.type === 'function_call_output' && pendingCallIds.has(item.callId)) {
      preserved.push(item);
    }
  }

  return { items: preserved, inFlightCount, pendingConfirmCount };
}

/** The talk so far, for the next persona: not the outgoing persona's instructions or completed tools. */
export function conversationSoFar<T>(
  session: voice.AgentSession<T>,
  env: Env = process.env,
  livePendingCallId?: string
): llm.ChatContext {
  const talk = session.currentAgent.chatCtx.copy({
    excludeInstructions: true,
    excludeFunctionCall: true,
    excludeConfigUpdate: true,
  });
  if (!flagOn('SILENT_WHISPER_BUS', env)) return talk;

  const sourceItems = session.currentAgent.chatCtx?.items;
  if (!Array.isArray(sourceItems) || !Array.isArray(talk.items) || sourceItems.length === 0) {
    return talk;
  }

  const preserved = extractPreservedToolItems(sourceItems, livePendingCallId);
  if (preserved.items.length > 0) {
    talk.items = [...talk.items, ...preserved.items];
    swapLog.info(
      {
        preservedInFlightCount: preserved.inFlightCount,
        preservedPendingConfirmCount: preserved.pendingConfirmCount,
        totalPreservedCount: preserved.items.length,
      },
      'PERSONA_SWAP_TOOLS_PRESERVED'
    );
  }
  return talk;
}

/**
 * The talk so far with the outgoing persona's replies marked as theirs, so the
 * next persona doesn't take them for its own past lines: after a handoff Peter
 * echoed Ferni's phrasing. Replies marked at an earlier swap keep their mark,
 * except the incoming persona's own, which are unmarked again (a swap back to
 * Ferni hands her own lines back as hers). Copies the messages it changes
 * (copy() shares them with the outgoing agent).
 */
export function markWhoSpoke(
  talk: llm.ChatContext,
  personaId: string,
  nextPersonaId?: string
): llm.ChatContext {
  const prefix = saidBy(personaName(personaId));
  const incoming = nextPersonaId ? personaName(nextPersonaId) : undefined;
  talk.items = talk.items.map((item) => {
    if (item.type !== 'message' || item.role !== 'assistant') return item;
    const [first, ...rest] = item.content;
    const marked = typeof first === 'string' ? splitSaidBy(first) : undefined;
    if (marked && marked.name !== incoming) return item;
    let content: llm.ChatMessage['content'];
    if (marked) content = [marked.text, ...rest];
    else
      content = typeof first === 'string' ? [prefix + first, ...rest] : [prefix, ...item.content];
    return llm.ChatMessage.create({
      id: item.id,
      role: 'assistant',
      content,
      createdAt: item.createdAt,
      interrupted: item.interrupted,
      extra: item.extra,
    });
  });
  return talk;
}

/** How long the next persona has to come up before the swap counts as failed */
export const SWAP_TIMEOUT_MS = 8_000;

/**
 * HANDOFF_SWAP_AFTER_PLAYOUT (#4784): the SDK swaps a tool's handoff in only once the tool
 * call's reply has played, so a long goodbye used up the 8 s and the handoff failed while
 * the outgoing persona was still talking (dev nightly, 2026-12-05: 9.3 s and 10.4 s).
 * With it on, the deadline waits while that reply is audible, up to this many timeouts.
 */
const SWAP_PLAYOUT_CAP = 4;

function swapAfterPlayout(): boolean {
  return flagOn('HANDOFF_SWAP_AFTER_PLAYOUT');
}

type Transitioning = { updateActivityTask?: { result: Promise<unknown> } };

/**
 * Ask the session to swap in `agent`, and return the SDK's transition for it.
 *
 * `updateAgent` returns nothing: the SDK runs the transition as a task it keeps on the
 * session (`updateActivityTask`, @livekit/agents 1.5.1 agent_session.js:446), after any
 * earlier one, and only logs a failure. A session that isn't running starts no task, so an
 * unchanged task means nothing was swapped.
 */
export function beginSwap<T>(
  session: voice.AgentSession<T>,
  agent: voice.Agent<T>
): Promise<unknown> {
  const before = (session as unknown as Transitioning).updateActivityTask;
  session.updateAgent(agent);
  const task = (session as unknown as Transitioning).updateActivityTask;
  if (!task || task === before) throw new Error('The call has no running session to swap in');
  return task.result;
}

/**
 * Offer `agent` with `onReady` and wait for the SDK to swap it in itself: a handoff the LLM
 * asked for returns it from its tool as `llm.handoff({ agent })`, and the SDK calls
 * `updateAgent` once the tool call is over. Returns that transition (wrapped: an async
 * function would otherwise wait for it).
 */
async function swapBySdk<T>(
  session: voice.AgentSession<T>,
  agent: voice.Agent<T>,
  onReady: (agent: voice.Agent<T>) => void,
  timeoutMs: number
): Promise<{ transition: Promise<unknown> }> {
  const before = (session as unknown as Transitioning).updateActivityTask;
  onReady(agent);
  const start = Date.now();
  let deadline = start + timeoutMs;
  const waitsForPlayout = swapAfterPlayout();
  for (;;) {
    const task = (session as unknown as Transitioning).updateActivityTask;
    if (task && task !== before && currentAgentOf(session) === agent) {
      return { transition: task.result };
    }
    // The outgoing reply still playing: the SDK can't swap yet, so that time isn't counted
    if (waitsForPlayout && agentAudible(session as unknown as { agentState?: string })) {
      deadline = Math.min(Date.now() + timeoutMs, start + SWAP_PLAYOUT_CAP * timeoutMs);
    }
    if (Date.now() >= deadline)
      throw new Error(`The handoff tool didn't swap within ${timeoutMs}ms`);
    if (sessionOver(session)) {
      throw new Error('The call ended before the handoff tool swapped'); // nothing to wait for
    }
    // eslint-disable-next-line no-await-in-loop -- polling for the SDK's own swap
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
  }
}

function sessionOver(session: object): boolean {
  const state = session as { _started?: boolean; _closing?: boolean };
  return state._started === false || state._closing === true;
}

function currentAgentOf<T>(session: voice.AgentSession<T>): unknown {
  try {
    return session.currentAgent;
  } catch {
    return undefined; // not running
  }
}

/** Rejects if `transition` hasn't finished within `timeoutMs` */
export async function within(transition: Promise<unknown>, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The next persona didn't start within ${timeoutMs}ms`)),
      timeoutMs
    );
  });
  try {
    await Promise.race([transition, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** What the factory adds to a persona so it can be swapped in and out of the call's session */
export interface SwapParts {
  agent: voice.Agent<UserData>;
  /** Removes only this persona's own listeners */
  release: () => Promise<void>;
  /** The call's first persona: its cleanup closes the session, so it runs at call end */
  ownsSession: boolean;
}

type SwappablePersona = SwapParts & {
  id: string;
  personaId: string;
  session: unknown;
  userData?: { personaId?: string };
};

export function isSwappable(persona: object): persona is SwappablePersona {
  return 'agent' in persona && 'release' in persona && 'ownsSession' in persona;
}

/** The latest swap per call: a late swap back must not undo a newer one */
const latestSwap = new WeakMap<object, number>();

/** Tries at swapping `from` back after a late SDK swap: a failed one would leave the call split */
const SWAP_BACK_ATTEMPTS = 2;

/**
 * The tool already returned `llm.handoff({ agent: offered })`, so a handoff given up on is
 * still swapped in by the SDK once the reply ends: the call then ran on the teammate's Agent
 * in the outgoing persona's voice, under its id (#4784). From the give-up this watches for
 * that for SWAP_PLAYOUT_CAP timeouts more (with the 8 s default: 32 s after the give-up, up
 * to 64 s after the handoff started), and swaps `from` back unless a newer handoff or the
 * call's end came first.
 */
function undoLateSwap(
  session: voice.AgentSession<UserData>,
  offered: SwappablePersona,
  from: SwappablePersona,
  swapNumber: number,
  timeoutMs: number
): void {
  const until = Date.now() + SWAP_PLAYOUT_CAP * timeoutMs;
  const stillOurs = (): boolean => latestSwap.get(session) === swapNumber && !sessionOver(session);
  const watch = (): void => {
    if (!stillOurs()) return;
    if (currentAgentOf(session) === offered.agent) {
      log.warn({ personaId: from.personaId }, 'HANDOFF_LATE_SWAP_UNDONE');
      void swapBack(session, from, offered, stillOurs, timeoutMs);
      return;
    }
    if (Date.now() < until) setTimeout(watch, 25).unref?.();
  };
  watch();
}

/**
 * Swap `from` back in, and once more if that fails or times out: the SDK runs transitions
 * in order, so the retry follows the failed one. Stops as soon as a newer handoff or the
 * call's end makes the swap back moot.
 */
async function swapBack(
  session: voice.AgentSession<UserData>,
  from: SwappablePersona,
  offered: SwappablePersona,
  stillOurs: () => boolean,
  timeoutMs: number
): Promise<void> {
  for (let attempt = 1; attempt <= SWAP_BACK_ATTEMPTS && stillOurs(); attempt++) {
    try {
      // eslint-disable-next-line no-await-in-loop -- one swap back at a time, by design
      await within(beginSwap(session, from.agent), timeoutMs);
      return;
    } catch (error) {
      log.error({ error: String(error), attempt }, '🎭 Could not swap back');
    }
  }
  // Every try failed: the call stays on the teammate's Agent under the outgoing persona's id
  if (stillOurs()) {
    log.error(
      { fromPersonaId: from.personaId, toPersonaId: offered.personaId },
      'HANDOFF_SWAP_BACK_FAILED'
    );
  }
}

/**
 * Swap `to` in for `from` in the call's session (or, with `onReady`, let the handoff tool
 * hand it to the SDK: swapBySdk), with the talk so far and `to`'s voice
 * (userData.personaId picks the voice for every line spoken), which `to` gets only once
 * it is on. If `to` doesn't come up, `from` is swapped back once the failed transition has
 * settled (the SDK runs them in order, so a swap back can't overtake it). `forget`
 * drops a persona from the orchestrator's agents; the session's owner stays, since its
 * cleanup ends the call.
 */
export async function swapPersona(
  from: SwappablePersona,
  to: object,
  forget: (persona: SwappablePersona) => void,
  onReady?: (agent: voice.Agent<UserData>) => void,
  timeoutMs = SWAP_TIMEOUT_MS
): Promise<void> {
  if (!isSwappable(to)) throw new Error("The next persona can't join the call's session");
  const session = from.session as voice.AgentSession<UserData>;
  const swapNumber = (latestSwap.get(session) ?? 0) + 1;
  latestSwap.set(session, swapNumber);
  let livePendingCallId: string | undefined;
  if (flagOn('SILENT_WHISPER_BUS')) {
    const { pendingFor } = await import('../../tools/domains/communication/outreach/index.js');
    const pending = pendingFor(session);
    if (pending && Date.now() <= pending.expiresAt && !pending.final) {
      livePendingCallId = pending.callId;
    }
  }
  const talk = conversationSoFar(session, process.env, livePendingCallId);
  await to.agent.updateChatCtx(
    flagOn('DIRECTOR_PERSONA_AWARE') ? markWhoSpoke(talk, from.personaId, to.personaId) : talk
  );
  let transition: Promise<unknown>;
  try {
    transition = onReady
      ? (await swapBySdk(session, to.agent, onReady, timeoutMs)).transition
      : beginSwap(session, to.agent);
  } catch (error) {
    forget(to); // not swapped in yet: nothing to swap back now
    await to.release();
    if (onReady && swapAfterPlayout()) undoLateSwap(session, to, from, swapNumber, timeoutMs);
    throw error;
  }
  try {
    await within(transition, timeoutMs);
  } catch (error) {
    forget(to);
    void transition
      .catch(() => undefined)
      .then(async () => {
        await to.release();
        if (latestSwap.get(session) !== swapNumber) return; // a newer handoff took over
        await within(beginSwap(session, from.agent), timeoutMs);
        if (latestSwap.get(session) === swapNumber && from.userData) {
          from.userData.personaId = from.personaId;
        }
      })
      .catch((e: unknown) => log.error({ error: String(e) }, '🎭 Could not swap back'));
    throw error;
  }
  // Only now: until the transition is done the outgoing persona's speech is still draining,
  // and a swap that times out must not leave the rest of it in the teammate's voice
  if (to.userData) to.userData.personaId = to.personaId;
  await from.release();
  if (!from.ownsSession) forget(from);
}

/** The personas built for each call, by id: the one `userData.personaId` names is on now */
const personasOfCall = new WeakMap<object, Map<string, object>>();

export function rememberPersona(session: object, persona: { id: string }): void {
  const known = personasOfCall.get(session) ?? new Map<string, object>();
  known.set(persona.id, persona);
  personasOfCall.set(session, known);
}

/**
 * The persona on the call now, for handlers the call's first persona wired once (transcript,
 * session state, tool tracking): every read goes to the persona `userData.personaId` names,
 * so they follow each swap and its rollback, as the voice does. Without single-session
 * handoffs it is `first` itself.
 */
export function personaOnCall<P extends { id: string }>(
  session: object,
  userData: { personaId?: string },
  first: P
): P {
  if (!singleSessionHandoffs()) return first;
  const now = (): P =>
    (personasOfCall.get(session)?.get(userData.personaId ?? first.id) as P | undefined) ?? first;
  return new Proxy(first, {
    get: (_, key) => Reflect.get(now(), key),
    has: (_, key) => Reflect.has(now(), key),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(now(), key),
  });
}

/** The Agent on the call now (an Agent can't be wrapped: the SDK's has private fields) */
export function agentOnCall<A>(session: voice.AgentSession<never>, first: A): () => A {
  if (!singleSessionHandoffs()) return () => first;
  return () => (currentAgentOf(session) as A | undefined) ?? first;
}
