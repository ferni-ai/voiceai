/**
 * A reply the caller cut off is committed as only what they heard, marked cut
 * (HEARD_TEXT_ONLY, #4663).
 *
 * LiveKit commits an interrupted reply with the text it forwarded to the captions
 * (agent_activity.js `forwardedTextFor`), which the caption pacer can run ahead of
 * the audio; a `session.say()` reply is committed whole however early it was cut.
 * Either way the model, TOLD_THIS_CALL and the transcript read words the caller
 * never heard as said.
 *
 * With the flag on, an interrupted assistant message is cut, as it is committed,
 * to the words that fit the reply's playout (playout-clock.ts: speaking, playing
 * through included, and no soft pause) at LiveKit's own caption pace, and ends in HEARD_MARK.
 * A word counts as heard only once all of it fits. The listener is prepended, so
 * every other reader of the item sees the heard text. With CUT_REPLY_IN_HISTORY
 * on, the unheard rest is its separately marked note (cut-reply-history.ts reads
 * the heard part through `heardTextOf` and `heardCommitOf`).
 *
 * Logs carry lengths only, never text.
 *
 * @module agents/shared/heard-text
 */

import { tokenize, voice, type llm } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { watchPlayout, type PlayoutSession } from './playout-clock.js';

const log = createLogger({ module: 'heard-text' });

/** Ends a reply committed as only its heard part. */
export const HEARD_MARK = '[cut off]';
/** The `extra` key on a message cut to its heard part. */
export const HEARD_EXTRA = 'heardOnly';
/** LiveKit's caption pace, syllables a second (transcription/synchronizer.js STANDARD_SPEECH_RATE, speed 1). */
export const CAPTION_SYLLABLES_PER_SEC = 3.83;

/** The leading words of `text` that `playedMs` of speech covers, as written (punctuation kept). */
export function heardPrefix(
  text: string,
  playedMs: number,
  perSec = CAPTION_SYLLABLES_PER_SEC
): string {
  let budget = (Math.max(0, playedMs) / 1000) * perSec;
  let end = 0;
  for (const [word, , wordEnd] of tokenize.basic.splitWords(text, true)) {
    budget -= tokenize.basic.hyphenateWord(word).length;
    if (budget < 0) break;
    end = wordEnd;
  }
  return text.slice(0, end).trimEnd();
}

function isCutReply(item: unknown): item is llm.ChatMessage {
  const m = item as Partial<llm.ChatMessage> | undefined;
  return m?.type === 'message' && m.role === 'assistant' && m.interrupted === true;
}

/** The heard part of a message this module cut (HEARD_MARK removed), else its text. */
export function heardTextOf(message: {
  readonly textContent?: string;
  readonly extra?: Record<string, unknown>;
}): string {
  const text = message.textContent ?? '';
  if (message.extra?.[HEARD_EXTRA] !== true) return text;
  return text === HEARD_MARK ? '' : text.replace(` ${HEARD_MARK}`, '');
}

// The message each cut speech was committed as: say() replies are not in its chatItems.
const commits = new WeakMap<object, llm.ChatMessage>();

/** The message this module cut for `speech`, if it cut one. */
export function heardCommitOf(speech: object): llm.ChatMessage | undefined {
  return commits.get(speech);
}

interface HeardSession extends PlayoutSession {
  prependListener: (event: string, fn: (ev: { item?: unknown }) => void) => unknown;
  readonly _activity?: { readonly currentSpeech?: unknown };
}

/** HEARD_TEXT_ONLY=on: commit cut replies in this session as only their heard part. Returns the detach. */
export function attachHeardText(
  session: HeardSession,
  opts: { sessionId: string },
  env: Env = process.env
): () => void {
  if (!flagOn('HEARD_TEXT_ONLY', env)) return () => {};
  // Playout of each speech, attributed to the one LiveKit is playing when a span closes.
  const played = new WeakMap<object, number>();
  const current = (): object | undefined => {
    const speech = session._activity?.currentSpeech;
    return typeof speech === 'object' && speech !== null ? speech : undefined;
  };
  const clock = watchPlayout(session, {
    onSpan: (ms) => {
      const speech = current();
      if (speech) played.set(speech, (played.get(speech) ?? 0) + ms);
    },
  });
  const onItem = (ev: { item?: unknown }): void => {
    const { item } = ev;
    if (!isCutReply(item)) return;
    clock.flush();
    const speech = current();
    const playedMs = speech ? (played.get(speech) ?? 0) : 0;
    const full = item.textContent ?? '';
    const heard = heardPrefix(full, playedMs);
    const others = item.content.filter((part) => typeof part !== 'string');
    item.content = [heard ? `${heard} ${HEARD_MARK}` : HEARD_MARK, ...others];
    item.extra = { ...item.extra, [HEARD_EXTRA]: true };
    if (speech) commits.set(speech, item);
    log.info(
      { sessionId: opts.sessionId, playedMs, heardChars: heard.length, fullChars: full.length },
      'HEARD_TEXT_ONLY'
    );
  };
  session.prependListener(voice.AgentSessionEventTypes.ConversationItemAdded, onItem);
  return () => {
    session.off(
      voice.AgentSessionEventTypes.ConversationItemAdded,
      onItem as (ev: unknown) => void
    );
    clock.stop();
  };
}
