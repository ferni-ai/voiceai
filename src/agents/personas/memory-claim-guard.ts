/**
 * Ferni never states a memory he can't point to.
 *
 * A sentence that says what the caller told him, or answers a question about the
 * caller's own life with names, places, numbers or dates (memory-claims.ts), must
 * find those in what he was given on this request: the caller's turns, the recall
 * notes and instructions, tool results. His own earlier replies don't count. A
 * claim that can't be found becomes a question or an honest "you haven't told me
 * that yet", and the reply's words end there, so nothing built on the invented memory
 * follows it. On a call with crisis risk (crisis-call-risk.ts; every crisis-guided
 * request is built after its risk is noted) the reply goes on instead, so the 988 line
 * after an invented memory still goes out (verifier review, Dec 28): only a later
 * sentence naming what the cut claim named, or a second ungrounded claim, is dropped.
 * A tool call later in the reply still runs (a look-up may ground it). Move 2 of the Dec 28 frontier list; nightly
 * invented-memory gate (#4580).
 *
 * Modes, from MEMORY_SPEECH_GROUNDED:
 * - off (default): nothing.
 * - shadow: the reply streams untouched; a would-be cut is logged (kind, how many
 *   specifics, persona; never words), so the rate can be read on dev first.
 * - on: each sentence is held to its end and checked. Upstream, the action-claim
 *   check already hands on whole sentences, so this adds little wait.
 *
 * Runs last in withActionClaimCheck (action-claim-guard.ts), after the caller voice guard.
 *
 * @module agents/personas/memory-claim-guard
 */
import { ReadableStream } from 'node:stream/web';

import { flagModeOf, type Env } from '../../config/env-flag.js';
import { crisisRiskThisCall, namesCrisisLine } from '../../services/safety/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  asksToRecall,
  claimGrounded,
  groundingOf,
  honestMemoryLine,
  lastAskOf,
  memoryClaimOf,
  namesAnyOf,
  type Grounding,
} from './memory-claims.js';
import { contentOf, hasToolCall, type ReplyChunk as Chunk } from './reply-chunks.js';
import { withText } from './said-by.js';

const log = createLogger({ module: 'MemoryClaimGuard' });

type MemoryClaimMode = 'off' | 'shadow' | 'on';

function memoryClaimGuardMode(env: Env = process.env): MemoryClaimMode {
  return flagModeOf('MEMORY_SPEECH_GROUNDED', env);
}

/** The model's reply stream (a test or a gate may hand on something else, passed through). */
function isReplyStream(value: unknown): value is ReadableStream<Chunk> {
  return typeof (value as { getReader?: unknown } | null)?.getReader === 'function';
}

/** Where one sentence ends in the text read so far (0 while it is still open). */
function sentenceEnd(text: string): number {
  const m = text.match(/(?<!\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|etc))[.!?]+["”’')\]]*(?:\s|(?=[A-Z]))/);
  return m?.index === undefined ? 0 : m.index + m[0].length;
}

interface Judge {
  /** What goes out for this sentence (on mode): itself, the honest line, or nothing. */
  judge: (sentence: string) => { text: string; cut: boolean };
}

/** A sentence pointing to crisis help: on a call with crisis risk it always goes out whole. */
const crisisHelp = (sentence: string): boolean =>
  namesCrisisLine(sentence) ||
  /\b(?:crisis (?:text )?line|lifeline|hotline|emergency|emergency room)\b/i.test(sentence);

/**
 * Judges each sentence of one reply against the record, once per sentence. `crisis`: the
 * call has crisis risk now (verifier review, Dec 28: "Please call 988, or ask Markus to stay
 * with you" must go out even when Markus was the cut claim's invention).
 */
function judgeFor(
  chatCtx: { items: readonly unknown[] },
  hold: boolean,
  persona: string,
  crisis: () => boolean
): Judge {
  const selfAsk = asksToRecall(lastAskOf(chatCtx));
  let grounding: Grounding | undefined; // read once, on the first sentence that makes a claim
  let last = ''; // the last sentence out, so the honest line is spaced from it
  let cut: readonly string[] | undefined; // what a claim already cut in this reply named
  return {
    judge(sentence) {
      if (hold && crisisHelp(sentence) && crisis()) {
        last = sentence;
        return { text: sentence, cut: false };
      }
      const claim = memoryClaimOf(sentence, selfAsk);
      const bad =
        claim && !claimGrounded(claim, (grounding ??= groundingOf(chatCtx))) ? claim : undefined;
      if (cut && (bad || namesAnyOf(sentence, cut))) return { text: '', cut: false }; // built on it
      if (!bad) {
        last = sentence;
        return { text: hold ? sentence : '', cut: false };
      }
      const fields = { persona, kind: bad.kind, specifics: bad.specifics.length };
      if (!hold) {
        log.info(fields, 'MEMORY_CLAIM_WOULD_CUT');
        return { text: '', cut: false };
      }
      log.warn(fields, 'MEMORY_CLAIM_CUT');
      cut = bad.specifics;
      const lead = sentence.match(/^\s*/)?.[0] ?? '';
      const trail = sentence.match(/\s*$/)?.[0] ?? '';
      const gap = lead || !last || /\s$/.test(last) ? '' : ' ';
      last = `${honestMemoryLine(bad)}${trail}`;
      return { text: `${gap}${lead}${last}`, cut: true };
    },
  };
}

/** The whole sentences at the front of the text, and what is left open. */
function takeSentences(text: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let rest = text;
  for (let end = sentenceEnd(rest); end > 0; end = sentenceEnd(rest)) {
    sentences.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return { sentences, rest };
}

/**
 * The model's reply, checked a sentence at a time for a memory the record doesn't
 * hold. In `on` mode such a sentence is replaced by an honest line and the reply
 * ends (on a call with crisis risk it goes on without what was built on it); in `shadow` mode it is only logged and the model's chunks go out untouched.
 */
export async function withMemoryClaimGuard<T>(
  reply: Promise<T> | T,
  chatCtx: { items: readonly unknown[] },
  env: Env = process.env,
  persona = 'ferni',
  /** The call's session: on a call with crisis risk a cut never ends the reply. */
  sessionId?: string
): Promise<T> {
  const stream = await reply;
  const mode = memoryClaimGuardMode(env);
  if (mode === 'off' || !isReplyStream(stream)) return stream;
  const hold = mode === 'on';
  const crisis = (): boolean => !!sessionId && crisisRiskThisCall(sessionId);
  const { judge } = judgeFor(chatCtx, hold, persona, crisis);
  const reader = stream.getReader();
  let shape: Chunk = ''; // the model's last words chunk: what goes out takes its form (said-by.ts)
  const out = (text: string): Chunk => withText(shape, text);

  const guarded = new ReadableStream<Chunk>({
    async start(controller) {
      let pending = '';
      /** Sends what the sentences leave out; true when the reply's words end here. */
      const send = (sentences: string[]): boolean => {
        for (const sentence of sentences) {
          const { text, cut } = judge(sentence);
          if (text) controller.enqueue(out(text));
          if (cut && !crisis()) return true;
        }
        return false;
      };
      let ended = false; // after a cut, no more words go out; tool calls still do
      const waiting: Chunk[] = []; // tool calls that came mid-sentence (on mode), sent once it closes
      const flush = (): void => {
        for (const chunk of waiting.splice(0)) controller.enqueue(chunk);
      };
      try {
        for (let next = await reader.read(); !next.done; next = await reader.read()) {
          const chunk = next.value;
          const content = contentOf(chunk);
          if (content === undefined) {
            // A tool call goes out after the sentence before it is judged whole. It runs
            // even after a cut: a memory look-up may be what grounds the claim.
            if (hold && hasToolCall(chunk) && pending && !ended) waiting.push(chunk);
            else controller.enqueue(chunk);
            continue;
          }
          if (!hold) controller.enqueue(chunk);
          shape = chunk;
          if (ended) continue;
          const { sentences, rest } = takeSentences(pending + content);
          pending = rest;
          ended = send(sentences);
          if (ended || sentences.length) flush();
        }
        if (pending && !ended) send([pending]);
        flush();
        controller.close();
      } catch (error) {
        log.debug({ error: String(error) }, 'memory claim guard read failed');
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch((error: unknown) => {
        log.debug({ error: String(error) }, 'reply cancel after the memory claim guard failed');
      });
    },
  });
  return guarded as T;
}
