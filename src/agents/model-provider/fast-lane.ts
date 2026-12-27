/**
 * Fast lane: chit-chat turns go to a faster model.
 *
 * Ferni's reply waits ~1 s for gemini-3.5-flash's first text; people answer in
 * ~200 ms. gemini-3.5-flash-lite answers in ~650 ms but picks the right tool
 * only 44% of the time (3.5-flash: 85%; eval-choice.ts, 2026-10-09). Most turns
 * need no tool ("it's been a long day"), so those go to the fast model and
 * anything that may need one (a request, an ask for a teammate, a question about
 * the world, the reply after a tool result) stays on the main model. A missed request still has the
 * tools, and the fast lane is itself hedged by the main model. A crisis turn always stays on the
 * main model, whatever its words (lane-request.ts).
 *
 * CASCADE_FAST_LANE=on turns it on (off by default); CASCADE_FAST_LANE_MODEL
 * picks the fast model.
 *
 * @module agents/model-provider/fast-lane
 */

import { llm, type APIConnectOptions } from '@livekit/agents';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { acceptsTeammateOffer, asksForTeammate } from '../../utils/teammate-talk.js';
import { NO_NEW_WORDS_NOTE, TURN_CONTEXT_HEADER } from '../multi-agent/turn-context-header.js';
import {
  createFastLaneScorer,
  extractFastLaneFeatures,
  scoreFastLane,
  type FastLaneScorer,
  type FastLaneScorerConfig,
  type ScoredLaneReason,
} from './fast-lane-router.js';
import { forwardPrewarm } from './forward-prewarm.js';
import { mainLaneRequired } from './lane-request.js';

const log = createLogger({ module: 'FastLane' });

type ChatOptions = Parameters<llm.LLM['chat']>[0];
type Env = Record<string, string | undefined>;

export function fastLaneEnabled(env: Env = process.env): boolean {
  return env.CASCADE_FAST_LANE === 'on';
}

/**
 * FAST_LANE_ZERO_TOOLS=on: strip tool declarations on verified tool-free fast-lane
 * chit-chat turns so flash-lite hits a dedicated 0-tool Vertex explicit cache (~250-350 ms faster TTFT).
 */
export function fastLaneZeroToolsEnabled(env: Env = process.env): boolean {
  return flagOn('FAST_LANE_ZERO_TOOLS', env);
}

/**
 * FAST_LANE_HANDOFF_CONSENT=on: a turn the handoff gate would let through (the caller asks for a
 * teammate or says yes to Ferni's offer of one) goes to the main model. On the fast lane with
 * FAST_LANE_ZERO_TOOLS it had no handoff tool, so Ferni said he'd bring them in and went quiet.
 */
function fastLaneHandoffConsentEnabled(env: Env = process.env): boolean {
  return flagOn('FAST_LANE_HANDOFF_CONSENT', env);
}

/**
 * The handoff gate's own consent reader (consentsToHandoff, tools/handoff/handoff-consent.ts),
 * passed in by whoever builds the model so this layer imports nothing from tools/. `speakingAs`
 * is the persona id the model speaks as.
 */
export type HandoffConsentReader = (chatCtx: llm.ChatContext, speakingAs?: string) => boolean;

/** A model config's consent reader, read as the persona that model speaks as (`personaId`). */
export function consentReaderOf(config: {
  consentsToHandoff?: HandoffConsentReader;
  personaId?: string;
}): HandoffConsentReader | undefined {
  const read = config.consentsToHandoff;
  return read && ((chatCtx) => read(chatCtx, config.personaId));
}

/** Whether these words may ask for something a tool does (a timer, a reminder, music). */
export function mayNeedTool(text: string): boolean {
  const f = extractFastLaneFeatures(text);
  return f.toolImperative > 0 || f.toolDomainNoun > 0 || f.memoryDirective > 0;
}

interface ItemView {
  type?: string;
  role?: string;
  textContent?: string;
}

/**
 * The caller's words this reply answers, or null when the reply follows a tool
 * call (that one stays on the main model). Pure, so it is tested directly.
 *
 * The note on a reply nobody prompted (NO_NEW_WORDS_NOTE, caller-turn.ts) is not
 * words: such a reply is driven by its instructions (a finished timer, a
 * greeting, a silence remark), which the fast model ignores. Dev, 2026-10-22
 * (#2507): the timer alert went fast on the note alone and the fast model
 * answered the note ("Oh, sorry, I didn't mean to ramble on there"), never
 * mentioning the timer. Without words it stays on the main model ('no_words').
 */
export function callerTurn(items: readonly ItemView[]): string | null {
  const said: string[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.type === 'function_call' || item.type === 'function_call_output') return null;
    if (item.type !== 'message') continue;
    if (item.role === 'assistant') break;
    // Per-turn reminders ride on the caller's message after a blank line
    // (withTurnStyleReminder); spoken words never hold a newline. Live, the
    // reminder's "a friend on a call" sent every turn to the main model.
    const text = (item.textContent ?? '').split('\n')[0];
    if (item.role === 'user' && !text.startsWith(TURN_CONTEXT_HEADER) && text !== NO_NEW_WORDS_NOTE)
      said.unshift(text);
  }
  return said.join(' ').trim();
}

/**
 * Ferni's line just before the caller's words, or '' when there is none. After a tool call
 * callerTurn is null, so this line is never read then.
 */
function agentLineBefore(items: readonly ItemView[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.type === 'message' && item.role === 'assistant') return item.textContent ?? '';
  }
  return '';
}

/** A question put to him about something other than himself ("should I tell her?"). */
export function asksAQuestion(text: string): boolean {
  return extractFastLaneFeatures(text).externalQuestion > 0;
}

type WordsReason = 'after_tool' | 'no_words' | 'teammate' | ScoredLaneReason;
/** 'crisis': the crisis gate kept the request on the main model (routeOf). */
type LaneReason = 'crisis' | WordsReason;

/**
 * Why a reply to these words goes where it goes (logged, so a misroute shows).
 *
 * 'teammate': the caller asks for a teammate or says one's name to them (asksForTeammate), or
 * says a plain yes to Ferni's offer of one (acceptsTeammateOffer, from `agentLine`).
 * Those words are not in MAY_NEED_TOOL on purpose: its other readers (tool acks, lead-ins,
 * the slow-turn sound) would then treat every "can I talk to Maya" as a tool request.
 */
function laneDecision(
  text: string | null,
  scorer?: FastLaneScorer,
  agentLine = ''
): { reason: WordsReason; score: number; scorerId: string } {
  if (text === null) return { reason: 'after_tool', score: 1, scorerId: 'structural' };
  if (!text) return { reason: 'no_words', score: 1, scorerId: 'structural' };
  if (asksForTeammate(text) || acceptsTeammateOffer(agentLine, text))
    return { reason: 'teammate', score: 1, scorerId: 'structural' };
  const decision = scoreFastLane(text, scorer);
  return { reason: decision.reason, score: decision.score, scorerId: decision.scorerId };
}

/** Whether a reply to these words can go to the fast model. */
export function chitChat(text: string | null, scorer?: FastLaneScorer): boolean {
  return laneDecision(text, scorer).reason === 'chat';
}

export interface LaneRoute {
  lane: 'fast' | 'main';
  reason: LaneReason;
}

/** What routeOf reads: a chat context, or any request with its items. */
export type RoutedRequest = { items: readonly unknown[] };

function routeWithScore(
  request: RoutedRequest,
  scorer?: FastLaneScorer
): LaneRoute & { score: number; scorerId: string } {
  if (mainLaneRequired(request)) {
    return { lane: 'main', reason: 'crisis', score: 1, scorerId: 'gate' };
  }
  const items = request.items as readonly ItemView[];
  const { reason, score, scorerId } = laneDecision(
    callerTurn(items),
    scorer,
    agentLineBefore(items)
  );
  return { lane: reason === 'chat' ? 'fast' : 'main', reason, score, scorerId };
}

/**
 * Where a request goes, for FastLaneLLM and the turn receipt alike: the main model when the
 * crisis gate marked it (lane-request.ts), else by the caller's words.
 */
export function routeOf(request: RoutedRequest, scorer?: FastLaneScorer): LaneRoute {
  const { lane, reason } = routeWithScore(request, scorer);
  return { lane, reason };
}

/**
 * CASUAL_DEPTH=on: the main model answers casual turns too, still without tools, and
 * they carry a note asking for a real take (personas/casual-depth-note.ts). On nightly
 * 2026-12-26 main-lane turns had a first text at 946 ms (median), fast-lane ones at 862 ms.
 */
export function casualDepthOn(env: Env = process.env): boolean {
  return flagOn('CASUAL_DEPTH', env);
}

export class FastLaneLLM extends llm.LLM {
  /** Inner models whose prewarm failure was already logged. */
  private readonly prewarmWarned = new WeakSet<object>();
  private readonly scorer: FastLaneScorer;

  constructor(
    readonly fast: llm.LLM,
    readonly main: llm.LLM,
    scorerOrConfig?: FastLaneScorer | FastLaneScorerConfig,
    private readonly consentsToHandoff?: HandoffConsentReader
  ) {
    super();
    this.scorer =
      scorerOrConfig && 'score' in scorerOrConfig
        ? scorerOrConfig
        : createFastLaneScorer(scorerOrConfig);
    // As in HedgedLLM: a failed child stream reports on its model's 'error'
    // event, and an unheard 'error' event would crash the process.
    for (const model of [fast, main]) {
      model.on('error', (ev: { error?: unknown }) =>
        log.warn({ model: model.label(), error: String(ev?.error) }, 'model error')
      );
    }
  }

  get model(): string {
    return this.main.model;
  }

  label(): string {
    return `fast-lane(${this.fast.label()} | ${this.main.label()})`;
  }

  /** Warm both lanes: any turn may go to either. */
  prewarm(): void {
    forwardPrewarm('FastLaneLLM', [this.fast, this.main], this.prewarmWarned);
  }

  /**
   * Where this turn goes: routeOf, then (FAST_LANE_HANDOFF_CONSENT) a fast turn the handoff gate
   * would let through goes to the main model. A reader that throws leaves the route as it was.
   */
  laneFor(chatCtx: llm.ChatContext): LaneRoute & { score: number; scorerId: string } {
    const route = routeWithScore(chatCtx, this.scorer);
    if (route.lane !== 'fast' || !this.consentsToHandoff || !fastLaneHandoffConsentEnabled())
      return route;
    try {
      if (!this.consentsToHandoff(chatCtx)) return route;
    } catch (error) {
      log.warn({ error: String(error) }, 'handoff consent read failed; route unchanged');
      return route;
    }
    return { lane: 'main', reason: 'teammate', score: 1, scorerId: 'handoff_consent' };
  }

  chat(opts: ChatOptions): llm.LLMStream {
    const items = opts.chatCtx.items as readonly ItemView[];
    const { lane, reason, score, scorerId } = this.laneFor(opts.chatCtx);
    // The last few item types show what kept a turn on the main model.
    const tail = items.slice(-4).map((i) => (i.type === 'message' ? i.role : i.type));
    const zeroTools = lane === 'fast' && fastLaneZeroToolsEnabled();
    const target = lane === 'fast' && !casualDepthOn() ? this.fast : this.main;
    log.info(
      {
        lane,
        reason,
        score: Math.round(score * 1000) / 1000,
        scorer: scorerId,
        tail,
        ...(zeroTools && { zeroTools: true }),
        ...(lane === 'fast' && target === this.main && { casualDepth: true }),
      },
      'FAST_LANE'
    );
    const laneOpts: ChatOptions = zeroTools ? { ...opts, toolCtx: undefined } : opts;
    if (zeroTools && 'geminiTools' in laneOpts) {
      delete (laneOpts as Record<string, unknown>).geminiTools;
    }
    return new LaneStream(this, laneOpts, target);
  }
}

/** Passes the chosen model's chunks through, so metrics are this LLM's. */
class LaneStream extends llm.LLMStream {
  private child?: llm.LLMStream;

  constructor(
    owner: FastLaneLLM,
    private readonly opts: ChatOptions,
    private readonly target: llm.LLM
  ) {
    super(owner, {
      chatCtx: opts.chatCtx,
      toolCtx: opts.toolCtx,
      connOptions: opts.connOptions as APIConnectOptions,
    });
  }

  close(): void {
    super.close();
    this.child?.close();
  }

  protected async run(): Promise<void> {
    this.child = this.target.chat({ ...this.opts, connOptions: this.connOptions });
    try {
      for await (const chunk of this.child) this.queue.put(chunk);
    } catch (error) {
      if (this.abortController.signal.aborted) return;
      throw error;
    }
  }
}
