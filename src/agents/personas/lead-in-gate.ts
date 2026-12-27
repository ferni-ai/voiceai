/**
 * Stop the same stock lead-in coming back reply after reply (LEAD_IN_GATE=on, off by default).
 *
 * Seth (2026-12-26): "Ferni keep saying 'honestly' and 'actually' over and over again ... same
 * with all the other agents." In the dev nightly of 2026-12-26 (60 calls, 379 replies) "actually"
 * ran 5.3 per 100 replies and "honestly" 3.2, nearly all of them the model's own and nearly all
 * mid-reply: "actually" as an intensifier in 18 of 20 ("that's actually a classic myth", "you
 * actually sent it"), "honestly" opening a later sentence or between commas in 11 of 12 ("Good
 * for you. Honestly, sometimes ..."). The opener gate (opener-gate.ts) only sees a reply's first
 * words, and a prompt note naming the words is what got them copied in the first place
 * (natural-transitions.ts, #6305), so this works on the words themselves, for every persona.
 *
 * The lead-ins (honestly, actually, I mean, genuinely, literally, truthfully, frankly, basically)
 * share one budget: the first one stays when the call's last LEAD_IN_WINDOW replies said none of
 * them, and every other one goes where it can go cleanly. People don't rotate through "honestly",
 * "actually" and "I mean"; they just don't lean on any of them. On the same nightly, with the
 * openers our own code adds after this gate removed (natural-transitions.ts, #6305) and replayed
 * as one long call, the shared budget took them all from 9.0 to 5.3 per 100 replies; a budget
 * per word reached 6.3. The words go before they reach TTS, captions and the saved history:
 * - opening a sentence or between commas: "Good for you. Honestly, sometimes" -> "Good for you.
 *   Sometimes"; "Yeah, honestly, some days" -> "Yeah, some days";
 * - closing a clause: "about that resume, actually." -> "about that resume.";
 * - as an intensifier: "you actually sent it" -> "you sent it".
 * Anywhere else it stays ("Honestly? No idea.", "I mean what I said", "How are you,
 * actually?"). Never on a reply carrying crisis guidance.
 *
 * Text waits only around a possible lead-in: a word that may be one waits for the word after it,
 * and a word ending in a comma waits one word in case a closing lead-in drops that comma.
 *
 * @module agents/personas/lead-in-gate
 */

import type { llm } from '@livekit/agents';
import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';

import { flagOn, type Env } from '../../config/env-flag.js';
import { TURN_CONTEXT_HEADER } from '../multi-agent/turn-context-header.js';
import type { HistoryItem } from './name-gate.js';
import { contentOf, type ReplyChunk as Chunk } from './reply-chunks.js';

/** Replies of the call a lead-in must be absent from before it may stay again. */
const LEAD_IN_WINDOW = 8;

const ONE_WORD = new Set([
  'honestly',
  'actually',
  'genuinely',
  'literally',
  'truthfully',
  'frankly',
  'basically',
]);
/** The ones that also work as an intensifier inside a clause ("you actually sent it"). */
const INTENSIFIER = new Set(['honestly', 'actually', 'genuinely', 'literally', 'basically']);
const ANY_LEAD_IN =
  /\b(honestly|actually|genuinely|literally|truthfully|frankly|basically|i\s+mean)\b/gi;

/** The lead-ins said in the call's last LEAD_IN_WINDOW replies, lower-case ("i mean"). */
function recentLeadIns(history: readonly HistoryItem[]): Set<string> {
  const replies = history
    .filter(
      (i) =>
        (i.type === undefined || i.type === 'message') &&
        i.role === 'assistant' &&
        !(i.textContent ?? '').startsWith(TURN_CONTEXT_HEADER)
    )
    .slice(-LEAD_IN_WINDOW);
  const seen = new Set<string>();
  for (const r of replies) {
    for (const m of (r.textContent ?? '').matchAll(ANY_LEAD_IN)) {
      seen.add(m[1].toLowerCase().replace(/\s+/g, ' '));
    }
  }
  return seen;
}

/** One word as it streams: leading quotes, the letters, trailing punctuation, then spaces. */
const UNIT = /^([("'“]*)([A-Za-z']+)([^A-Za-z'\s]*)(\s*)$/;
/** Nothing spoken yet, or the last sentence ended: a dropped lead-in hands its capital on. */
const SENTENCE_START = /(?:^(?:\s|<[^>]*>|\[[^\]]*\])*|[.!?…]\s+)$/;

/**
 * A word still streaming, or whose next word isn't known yet. "I" waits for a whole next word
 * ("mean,"); any other word for the next one to start.
 */
function waits(unit: string, next: string | undefined): boolean {
  if (next === undefined || !/\s$/.test(unit)) return true;
  return UNIT.exec(unit)?.[2].toLowerCase() === 'i' && !/\s$/.test(next);
}

/** The "mean" of "I mean", in its parts, or null. */
const meanIn = (unit = ''): RegExpExecArray | null =>
  /^mean\b/i.test(unit) ? UNIT.exec(unit) : null;

/** Decides each word of one reply in order; `out` is what may go out, `held` what waits. */
class LeadInFilter {
  out = '';
  private held = '';
  private capNext = false;
  private readonly kept = new Set<string>();

  constructor(private readonly recent: Set<string>) {}

  /** Decide words while their next word is known; `final` once the reply has ended. */
  feed(units: string[], final: boolean): number {
    let i = 0;
    while (i < units.length && (final || !waits(units[i], units[i + 1]))) i += this.take(units, i);
    if (final) this.flush();
    return i;
  }

  /** Decide the word at `i`, and "mean" with its "I"; how many units that took. */
  private take(units: string[], i: number): number {
    const m = UNIT.exec(units[i]);
    const word = m?.[2].toLowerCase() ?? '';
    const mean = word === 'i' ? meanIn(units[i + 1]) : null;
    if (mean) {
      this.decide('i mean', units[i] + mean[1] + mean[2], mean[3], mean[4], units[i + 2]);
      return 2;
    }
    if (m && ONE_WORD.has(word)) this.decide(word, m[1] + m[2], m[3], m[4], units[i + 1]);
    else this.emit(units[i]);
    return 1;
  }

  private decide(key: string, word: string, punct: string, space: string, next?: string): void {
    const whole = word + punct + space;
    if (this.recent.size === 0 && this.kept.size === 0) {
      this.kept.add(key);
      this.emit(whole);
      return;
    }
    const before = this.out + this.held;
    if (punct.startsWith(',')) {
      // "Honestly, sometimes" / "Yeah, honestly, some days": the word and its comma go.
      if (SENTENCE_START.test(before)) this.capNext = true;
      return;
    }
    if (/^[.!…]/.test(punct) && /,\s*$/.test(this.held)) {
      // "about that resume, actually.": the comma before it goes too. Not in a question:
      // "How are you, actually?" asks again, and means it.
      this.held = this.held.replace(/,\s*$/, '') + punct + space;
      return;
    }
    const inClause = /[A-Za-z']\s+$/.test(before) && punct === '' && /^[a-z]/.test(next ?? '');
    if (INTENSIFIER.has(key) && inClause) return; // "you actually sent it" -> "you sent it"
    this.emit(whole);
  }

  private emit(text: string): void {
    let t = text;
    if (this.capNext && /[A-Za-z]/.test(t)) {
      t = t.replace(/[A-Za-z]/, (c) => c.toUpperCase());
      this.capNext = false;
    }
    this.out += this.held;
    this.held = '';
    // A word ending in a comma waits: a closing lead-in after it takes the comma.
    if (/,\s*$/.test(t)) this.held = t;
    else this.out += t;
  }

  private flush(): void {
    this.out += this.held;
    this.held = '';
  }
}

/**
 * The reply with repeated lead-ins taken out, streamed. Returns `input` untouched when
 * LEAD_IN_GATE is off or the reply carries crisis guidance.
 */
export function withLeadInGate(
  input: ReadableStream<Chunk>,
  opts: { history: readonly HistoryItem[]; guided?: boolean; env?: Env }
): ReadableStream<Chunk> {
  if (opts.guided || !flagOn('LEAD_IN_GATE', opts.env ?? process.env)) return input;
  const filter = new LeadInFilter(recentLeadIns(opts.history));
  let raw = '';
  let used = 0; // characters of raw already decided
  let sent = 0; // characters of filter.out already enqueued
  let template: Chunk | null = null;

  const push = (controller: ReadableStreamDefaultController<Chunk>, final: boolean): void => {
    const rest = raw.slice(used);
    const units = rest.match(/\S+\s*|\s+/g) ?? [];
    const n = filter.feed(units, final);
    used += units.slice(0, n).join('').length;
    const text = filter.out.slice(sent);
    sent = filter.out.length;
    if (!text) return;
    if (typeof template === 'string' || template === null) controller.enqueue(text);
    else {
      const c = template as llm.ChatChunk;
      controller.enqueue({ ...c, delta: { ...c.delta, content: text } });
    }
  };

  return new ReadableStream<Chunk>({
    async start(controller) {
      try {
        for await (const chunk of input) {
          const content = contentOf(chunk);
          if (content === undefined) {
            push(controller, true); // a tool call or sentinel: settle what came before it
            controller.enqueue(chunk);
            continue;
          }
          raw += content;
          template = chunk;
          push(controller, false);
        }
        push(controller, true);
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });
}
