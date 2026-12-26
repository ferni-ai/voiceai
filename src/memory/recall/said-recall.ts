/**
 * What was said on any earlier call, by the caller or by Ferni, quoted when a turn is about it
 * (RECALL_EVERY_CALL, off by default).
 *
 * Extraction keeps facts and drops the rest: the name of a book Ferni suggested, the reason
 * someone gave. episodes.ts quotes the caller's lines from their last eight calls; this covers
 * every call and both sides. Each call is indexed once, at the start of a later one, and only
 * vectors and places are kept (ports/said-store.ts). The words are read from the call when a
 * turn matches, while the caller is still speaking, so a reply never waits for them.
 *
 * Ferni's own lines can hold a wrong guess about the caller ("You played hockey, right?"), and
 * quoted later one reads like a fact. So a turn that asks what is true of the caller is given only
 * the caller's lines, and any other turn is told which words were Ferni's.
 *
 * @module memory/recall/said-recall
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isForgottenPassage } from '../domain/forgotten.js';
import type { IndexedCall, PassagePlace, SaidStore, SaidTurn } from '../ports/said-store.js';
import { asksAboutTheirLife, asksWhatTheyTold } from './asked-recall.js';
import { ago, type EpisodeRecall } from './episodes.js';
import { forgottenInProcess, forgottenTopicsOrNull } from './forget.js';
import { toInt8 } from './one-store-index.js';
import { passageText, placesIn } from './said-passages.js';
import {
  createSemanticIndex,
  estimateTokens,
  factSearchEmbedder,
  factSearchModel,
  withinTokens,
  type RetrievalEmbedder,
  type SemanticIndex,
} from './semantic-recall.js';
import { smallTalkGate } from './small-talk-gate.js';

const log = createLogger({ module: 'SaidRecall' });

/** Passages searched, newest first: about 3 MB. */
const MAX_PASSAGES = 4000;
/** Calls indexed before the first search (the last ones matter most), then indexed or tidied behind it. */
const CALLS_FIRST = 3;
const CALLS_LATER = 20;
/**
 * Quoted words a turn may carry, in tokens: when they ask about it, and otherwise. On LongMemEval
 * all the evidence was quoted for 80% of questions at 1,000 tokens and 62% at 500.
 */
const TOKENS_ASKED = 1000;
const TOKENS_USUAL = 150;
/** Asked, the nearest passages come as they rank: enough short ones to fill the budget. */
const RANKED = { minMargin: 0, nearBest: Infinity, max: 16 };

/** Asking for something Ferni said ("what was that book you told me about?"). */
const WHAT_YOU_SAID =
  /\b(?:what|which|who|where|when|how)\b.*\byou (?:said|told|suggested|recommended|mentioned|gave|sent)\b|\b(?:did|didn't) you (?:say|tell|suggest|recommend|mention)\b/i;

export const recallEveryCallEnabled = (env: Env = process.env): boolean =>
  flagOn('RECALL_EVERY_CALL', env);

const asksWhatWasSaid = (text: string): boolean =>
  asksAboutTheirLife(text) || WHAT_YOU_SAID.test(text);

/** Something Ferni did for them ("I booked your table for six"): his own line is the record of it. */
const DID_IT =
  /\bi(?:'ve| have)? (?:(?:just|already|also|now) )*(?:booked|scheduled|reserved|ordered|confirmed|created|added|sent|emailed|texted|set up)\b/i;

/** The lines that can answer this turn: asked what is true of them, not what Ferni supposed. */
function answering(said: string): (quote: Quote) => boolean {
  const theirsOnly = asksWhatTheyTold(said) && !WHAT_YOU_SAID.test(said);
  return (q) => !theirsOnly || q.who === 'caller' || DID_IT.test(q.text.replace(/’/g, "'"));
}

interface Quote {
  id: string;
  at: string;
  who: SaidTurn['who'];
  text: string;
}

function formatSaid(quotes: readonly Quote[], now: number): string | null {
  if (quotes.length === 0) return null;
  const who = (q: Quote): string => (q.who === 'caller' ? 'they said' : 'you said, not them');
  return [
    'From earlier calls, word for word (as of then; it may have changed since; speech-to-text may have garbled it, so if a quote is unclear, ask rather than assert):',
    ...(quotes.some((q) => q.who === 'ferni')
      ? [
          "Only their own lines tell you what is true of them. A guess of yours about them is still a guess: if they never said it, tell them you don't know.",
        ]
      : []),
    ...quotes.map((q) => `- (${ago(q.at, now)}, ${who(q)}) "${q.text}"`),
  ].join('\n');
}

export interface SaidRecallDeps {
  userId: string;
  /** When this call started: its own lines are not "earlier". */
  before: Date;
  store?: SaidStore;
  embed?: RetrievalEmbedder;
  model?: Promise<string>;
  now?: () => number;
  /** Topics the caller asked to forget, or null if unreadable: then nothing is quoted. */
  forgotten?: () => Promise<string[] | null>;
}

/** Embeds a call's passages and saves where they are. */
async function indexCall(
  deps: SaidRecallDeps & { store: SaidStore; embed: RetrievalEmbedder },
  callId: string,
  model: string,
  forgotten: readonly string[]
): Promise<IndexedCall | undefined> {
  const call = await deps.store.call(deps.userId, callId);
  if (!call) return undefined;
  const parts = call.turns.flatMap((turn) =>
    placesIn(turn)
      .filter((p) => !isForgottenPassage(turn.text.slice(p.from, p.to), forgotten))
      .map((place) => ({ place, text: passageText(call, turn, place) }))
  );
  const texts = parts.map((p) => p.text);
  const vectors = texts.length > 0 ? await deps.embed(texts, 'document') : [];
  const made = parts.flatMap((p, i) =>
    vectors[i]?.length ? [{ place: p.place, vector: toInt8(vectors[i]) }] : []
  );
  // Half a call indexed would never be finished: try again on the next one
  if (made.length < parts.length) return undefined;
  const indexed: IndexedCall = {
    id: call.id,
    at: call.at,
    model,
    topics: forgotten.length,
    places: made.map((m) => m.place),
    vectors: made.map((m) => m.vector),
  };
  await deps.store.save(deps.userId, indexed);
  return indexed;
}

/**
 * Takes out of the index what may no longer be found: a call that is gone, and passages whose
 * turn is gone or is about a topic forgotten since. None of it could be quoted any more.
 */
async function tidyCall(
  { store, userId }: { store: SaidStore; userId: string },
  indexed: IndexedCall,
  forgotten: readonly string[]
): Promise<void> {
  const call = await store.call(userId, indexed.id);
  if (!call) {
    await store.remove(userId, indexed.id);
    return;
  }
  const texts = new Map(call.turns.map((t) => [t.id, t.text]));
  const kept = indexed.places.flatMap((place, i) => {
    const text = texts.get(place.turn)?.slice(place.from, place.to);
    return text && !isForgottenPassage(text, forgotten)
      ? [{ place, vector: indexed.vectors[i] }]
      : [];
  });
  await store.save(userId, {
    ...indexed,
    topics: forgotten.length,
    places: kept.map((k) => k.place),
    vectors: kept.map((k) => k.vector),
  });
}

/**
 * The calls a search can use. Once the index was read only as far as MAX_PASSAGES, an older call
 * may well be indexed already, and its passages would not be searched: it is left alone.
 */
function withinReach(ids: readonly string[], read: readonly IndexedCall[]): readonly string[] {
  if (read.reduce((n, c) => n + c.places.length, 0) < MAX_PASSAGES) return ids;
  const seen = new Set(read.map((c) => c.id));
  return ids.slice(
    0,
    ids.reduce((last, id, i) => (seen.has(id) ? i + 1 : last), 0)
  );
}

export function createSaidRecall(given: SaidRecallDeps): EpisodeRecall {
  const { userId, store } = given;
  const embed = given.embed ?? factSearchEmbedder;
  const where = new Map<string, { call: IndexedCall; place: PassagePlace }>();
  /** Words read for a match; undefined: gone, or not to be quoted. */
  const read = new Map<string, Quote | undefined>();
  const quoted = new Set<string>();
  const thisTurn = new Set<string>();
  let forgotten: string[] = [];
  let index: SemanticIndex | undefined;
  let said = '';
  let used = 0;

  const fetchQuote = async (id: string): Promise<void> => {
    const at = where.get(id);
    if (!at || !store || read.has(id)) return;
    try {
      const turn = await store.turn(userId, at.call.id, at.place.turn);
      const text = turn?.text.slice(at.place.from, at.place.to).trim();
      read.set(id, turn && text ? { id, at: at.call.at, who: turn.who, text } : undefined);
    } catch (error) {
      log.debug({ error: String(error) }, 'Passage not read');
    }
  };

  const build = async (): Promise<void> => {
    if (!store) return;
    const topics = await (given.forgotten ?? (() => forgottenTopicsOrNull(userId)))();
    if (topics === null) {
      log.warn('Forgotten topics unreadable: quoting nothing this call');
      return;
    }
    forgotten = topics;
    const [model, all, ids] = await Promise.all([
      given.model ?? factSearchModel(),
      store.indexed(userId, MAX_PASSAGES),
      store.callIds(userId, given.before),
    ]);
    const current = all.filter((c) => c.model === model);
    const have = new Set(current.map((c) => c.id));
    const missing = withinReach(ids, all).filter((id) => !have.has(id));
    const make = async (id: string): Promise<IndexedCall | undefined> =>
      indexCall({ ...given, store, embed }, id, model, topics).catch((error: unknown) => {
        log.warn({ error: String(error) }, 'Call not indexed');
        return undefined;
      });
    const first = await Promise.all(missing.slice(0, CALLS_FIRST).map(make));
    const calls = [...first.flatMap((c) => c ?? []), ...current].sort((a, b) =>
      b.at.localeCompare(a.at)
    );
    const items = calls
      .flatMap((call) =>
        call.places.map((place, i) => {
          const id = `${call.id}:${place.turn}:${place.from}`;
          return { id, call, place, vector: call.vectors[i] };
        })
      )
      .slice(0, MAX_PASSAGES);
    for (const { id, call, place } of items) where.set(id, { call, place });
    index = createSemanticIndex(
      items.map(({ id, vector }) => ({ id, text: '', vector })),
      embed,
      undefined,
      {
        smallTalk: smallTalkGate,
        onTurn: () => {
          const limits = asksWhatWasSaid(said) ? RANKED : undefined;
          for (const id of index?.matches(limits).keys() ?? []) void fetchQuote(id);
        },
      }
    );
    await index.ready;
    log.info({ calls: calls.length, passages: items.length }, 'Said index ready');
    // One at a time, behind the call: an old account fills over a few calls
    void (async () => {
      for (const id of missing.slice(CALLS_FIRST, CALLS_FIRST + CALLS_LATER)) await make(id);
      const known = new Set(ids);
      const stale = current.filter((c) => !known.has(c.id) || c.topics !== topics.length);
      for (const c of stale.slice(0, CALLS_LATER)) {
        // eslint-disable-next-line no-await-in-loop -- one at a time, behind the call
        await tidyCall({ store, userId }, c, topics).catch((error: unknown) =>
          log.warn({ error: String(error) }, 'Indexed call not tidied')
        );
      }
    })();
  };

  return {
    ready: build().catch((error: unknown) =>
      log.warn({ error: String(error) }, 'Earlier calls not loaded')
    ),
    observe: (text) => {
      said = text;
      index?.observe(text);
    },
    take: () => {
      if (!index) return null;
      const asked = asksWhatWasSaid(said);
      const topics = [...forgotten, ...forgottenInProcess(userId)];
      const fresh = [...index.matches(asked ? RANKED : undefined).keys()]
        // Asked again on a later turn, he can say it again
        .filter((id) => !thisTurn.has(id) && (asked || !quoted.has(id)))
        .flatMap((id) => read.get(id) ?? [])
        .filter(answering(said))
        .filter((q) => !isForgottenPassage(q.text, topics));
      const budget = asked ? TOKENS_ASKED : TOKENS_USUAL;
      const picked = withinTokens(fresh, (q) => q.text, budget - used);
      for (const q of picked) {
        quoted.add(q.id);
        thisTurn.add(q.id);
      }
      used += estimateTokens(picked.map((q) => q.text));
      return formatSaid(picked, (given.now ?? Date.now)());
    },
    newTurn: () => {
      used = 0;
      said = '';
      thisTurn.clear();
      index?.newTurn();
    },
  };
}
