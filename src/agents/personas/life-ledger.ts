/**
 * What Ferni has told this caller about his own life, kept across calls.
 *
 * A friend's life holds still between calls: the goat that got out last week
 * gets out again, the wife who teases about the coffee is the same wife. Ferni
 * improvised a new life every call (dev, 2026-10-05: a neighbor's runaway goat
 * ate his wife's marigolds; the next call a crow and a pizza; the next his
 * second cup of coffee) and nothing remembered what he had said to whom, so
 * details could contradict each other and nothing could become a running
 * thread.
 *
 * During a call his committed replies are collected. When it ends, a small
 * model lists the concrete things he said about himself; each must share a
 * word with what he actually said (no invented facts), and they are stored
 * under the caller. On the next call the first recall note carries the most
 * recent ones, so he stays consistent and can pick a thread back up.
 *
 * LIFE_LEDGER=off turns it off. FERNI_SELF_MEMORY=on keeps only his life:
 * jokes, hypotheticals and remarks about the call itself are dropped, and the
 * extractor sees his core biography and leaves out anything that contradicts
 * it, so an improvised detail can't become a lasting "fact" against who he is.
 *
 * @module agents/personas/life-ledger
 */

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getDisplayName, isKnownId } from '../../personas/persona-ids.js';
import { getPersonaPronouns, type PersonaPronouns } from '../../personas/persona-pronouns.js';
import { selfRecallEnabled } from './self-recall.js';
import * as ownRules from './self-memory-own.js';
import { writeHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'LifeLedger' });

/**
 * The name a persona goes by ("Peter", not "peter" from "peter-john"). Facts
 * are extracted and written in the third person under this name.
 */
export function personaDisplayName(personaId: string): string {
  if (isKnownId(personaId)) return getDisplayName(personaId);
  const first = personaId.split('-')[0] ?? personaId;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

export function lifeLedgerEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.LIFE_LEDGER !== 'off';
}

export function selfMemoryEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.FERNI_SELF_MEMORY === 'on';
}

/** A stored fact retract-ledger-facts.ts marked as not his life keeps `retracted: true` and is never recalled. */
export interface LedgerFact {
  personaId: string;
  fact: string;
  /** ISO time the call ended. */
  saidAt: string;
  /** Set when a later call's fact replaced it (FERNI_SELF_RECALL); never recalled again. */
  supersededAt?: string;
}

/** The slice of storage this needs; injected so tests need no database. */
export interface LedgerStore {
  save(userId: string, facts: LedgerFact[]): Promise<void>;
  recent(userId: string, personaId: string, limit: number): Promise<LedgerFact[]>;
}

/** Lists what was said about himself, from his lines; injected so tests need no model. */
export type FactExtractor = (
  personaName: string,
  lines: string[],
  pronouns?: PersonaPronouns
) => Promise<string[]>;

const MAX_FACTS_PER_CALL = 8;
const MAX_FACT_WORDS = 20;
export const RECALL_LIMIT = 10;
const STOP = new Set(
  "that this they them their with what have from about your just like been were when then there some would could should into only also very really honestly actually ferni ferni's peter maya alex jordan nayan".split(
    ' '
  )
);
export const contentWords = (t: string): Set<string> =>
  new Set((t.toLowerCase().match(/[a-z']{4,}/g) ?? []).filter((w) => !STOP.has(w)));

/** Keep facts that are short and grounded in what he actually said, once each. */
export function groundedFacts(facts: string[], lines: string[]): string[] {
  const said = contentWords(lines.join(' '));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of facts) {
    const fact = raw.replace(/^[\s\-*\d.)]+/, '').trim();
    if (!fact || fact.split(/\s+/).length > MAX_FACT_WORDS) continue;
    const words = [...contentWords(fact)];
    // Most of a fact's words must come from his lines: no invented details.
    if (words.length === 0 || words.filter((w) => said.has(w)).length / words.length < 0.5)
      continue;
    const key = fact.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(fact);
  }
  return out.slice(0, MAX_FACTS_PER_CALL);
}

/**
 * Not his life: "Ferni would end up eating his own wallet by Tuesday" (a joke),
 * "Ferni got mixed up and confused the tea talk" (the call itself). Both were
 * saved for a prod caller on 2026-10-10, half of that call's ledger.
 */
const HYPOTHETICAL = /^[\w-]+(?:'s)?\s+(?:would|wouldn't|could|couldn't|might)\b/i;
const ABOUT_THE_CALL =
  /\b(?:the|this|our) (?:conversation|call|chat|topic)\b|\b(?:mixed up|confused|misheard|misunderstood)\b.*\b(?:talk|conversation|question|said)\b/i;

/**
 * A moment, not his life: "Ferni is about to head out to find a houseplant
 * replacement" was kept on a prod call (2026-10-17) and came back on the next
 * one, an hour later, as a reason to leave in the middle of a question about
 * the caller's phone number. Never kept, and never recalled if already kept.
 */
const LEAVING =
  /\b(?:heading|head|stepping|step|popping|pop|running|run|dashing) (?:out|off)\b|\babout to leave\b|\b(?:has|had|needs?|got) to (?:run|get going|go now|hop off)\b/i;

export function aboutToLeave(fact: string): boolean {
  return LEAVING.test(fact);
}

/** Drop the lines that aren't about his life (FERNI_SELF_MEMORY); `own`: SELF_MEMORY_OWN_FACTS. */
export function lifeFactsOnly(facts: string[], own = false): string[] {
  return facts.filter((f) => {
    const fact = f.replace(/^[\s\-*\d.)]+/, '').trim();
    const joke = HYPOTHETICAL.test(fact) && !(own && ownRules.HIS_LEANING.test(fact));
    return !joke && !(ABOUT_THE_CALL.test(fact) && !(own && ownRules.HIS_PEOPLE.test(fact)));
  });
}

export function factDocId(f: LedgerFact): string {
  return `${f.personaId}_${createHash('sha1').update(f.fact.toLowerCase()).digest('hex').slice(0, 16)}`;
}

/**
 * RECALL_BRIDGE: his life waits until they ask about him or it connects. The
 * old footer invited "pick a thread back up", and on a dev call (2026-10-11)
 * Ferni answered "Still on there." with the caller's mail and then his own.
 */
export const BRIDGE_FOOTER =
  "This is your life, kept here so you stay consistent with it, not things to bring up. Don't volunteer any of them while they're on another topic or just saying hi: mention one only when they ask about you or what they just said is about the same thing. When they ask about something you told them, it is one of these; never make up a different event in its place. Don't repeat these back or list them.";

export const THREAD_FOOTER =
  'This is your life: stay consistent with it, and if it fits, pick a thread back up the way a friend would ("the goat got out again"). When they ask about something you told them, it is one of these; never make up a different event in its place. Don\'t repeat these back or list them.';

/** The note for the first turn of a call, or null when there is nothing. */
export function formatLedger(
  facts: LedgerFact[],
  userName?: string,
  now: number = Date.now(),
  opts: { bridge?: boolean } = {}
): string | null {
  if (facts.length === 0) return null;
  const who = userName || 'them';
  const lines = facts.map((f) => {
    const days = Math.floor((now - Date.parse(f.saidAt)) / 86_400_000);
    const when = Number.isNaN(days)
      ? ''
      : days < 1
        ? ' [told today]'
        : days === 1
          ? ' [told yesterday]'
          : ` [told ${days} days ago]`;
    return `- ${f.fact}${when}`;
  });
  return [
    `[WHAT YOU'VE TOLD ${who.toUpperCase()} ABOUT YOUR OWN LIFE ON EARLIER CALLS]`,
    ...lines,
    opts.bridge
      ? BRIDGE_FOOTER
      : THREAD_FOOTER,
  ].join('\n');
}

const EXTRACT_PROMPT = (name: string, p: PersonaPronouns) =>
  `Below are things ${name} said on a phone call. List the concrete things ${name} said about ${name}'s OWN life: what happened to ${p.object}, people and pets in ${p.possessive} life, places, habits, opinions and plans. One per line, under 15 words, in the third person ("${name}'s neighbor teases ${p.object} about ${p.possessive} coffee"). Only what ${name} states about ${name} ("I", "my", "we"): a remark about a situation in general ("a slow week can be nice") is a reaction to the other person, not part of ${name}'s life. Leave out anything about the other person, advice, and generic small talk. If there is nothing, reply NONE.`;

/** With FERNI_SELF_MEMORY: only real claims about his life. */
const SELF_MEMORY_PROMPT = (name: string, p: PersonaPronouns) =>
  `${EXTRACT_PROMPT(name, p)} Leave out jokes, hypotheticals ("${name} would end up...") and remarks about the call itself.`;

/**
 * A second, narrower question: which facts the biography explicitly rules out.
 * Asked inside the extraction prompt, gemini-3.5-flash-lite either kept "Ferni
 * is an only child" / "grew up in Ohio" (6/6 runs) or dropped everything the
 * biography doesn't mention (4/4). A looser "conflicts with" also dropped
 * facts that fit it ("has a brother who lives out West": he is third of
 * seven), so each verdict must quote the biography words it contradicts, and
 * a quote that isn't in the biography doesn't count.
 */
const CONFLICT_PROMPT = (name: string, biography: string, p: PersonaPronouns) =>
  `Here is ${name}'s biography, in ${p.possessive} voice:\n"""\n${biography.trim()}\n"""\nBelow are numbered facts about ${name}. List only the facts the biography explicitly rules out: it states something they cannot both be true with (a different age, a different hometown or country ${p.subject} grew up in, a different number of siblings, a different marital status). A fact the biography doesn't mention, or that fits with it, is fine; when unsure, it is fine. For each fact it rules out, write one line: the fact's number, a "|", then the exact words from the biography it contradicts. If none, reply NONE.`;

const biographies = new Map<string, Promise<string>>();
/**
 * The persona's core biography, or '' when it has none (warned once). Looked
 * up where the bundle loader looks, by working directory (src/ locally,
 * dist/personas/bundles/ in the image), not next to this module: in the
 * esbuild agent bundle this module lives at dist/agents/, so a path relative
 * to it would miss.
 */
export function biographyCore(personaId: string): Promise<string> {
  let bio = biographies.get(personaId);
  if (!bio) {
    bio = (async () => {
      const { getBundleSearchPaths } = await import('../../personas/bundles/loader.js');
      for (const root of getBundleSearchPaths()) {
        const text = await readFile(join(root, personaId, 'identity', 'biography-core.md'), 'utf8').catch(() => '');
        if (text) return text;
      }
      log.warn({ personaId }, 'No biography-core.md found; the biography check is skipped');
      return '';
    })();
    biographies.set(personaId, bio);
  }
  return bio;
}

/**
 * With FERNI_SELF_RECALL: the biography plus the own-life sheet (his age and
 * friends), so "Ferni is fifty-two" is checked against "You're fifty-seven"
 * instead of being saved (it was, on 2026-10-11's eval: the core biography
 * gives no age).
 */
async function canonText(
  personaId: string,
  env?: Record<string, string | undefined>
): Promise<string> {
  const bio = await biographyCore(personaId);
  if (!selfRecallEnabled(env)) return bio;
  const { getBundleSearchPaths } = await import('../../personas/bundles/loader.js');
  for (const root of getBundleSearchPaths()) {
    const own = await readFile(
      join(root, personaId, 'identity', 'character-own-life.md'),
      'utf8'
    ).catch(() => '');
    if (own) return `${bio.trim()}\n\n${own.trim()}`;
  }
  return bio;
}

const SUPERSEDE_PROMPT = (name: string) =>
  `Below are things ${name} told a friend on earlier calls (numbered), then what ${name} told them today. List the numbers of the earlier things today's make no longer true or replace with a newer version of the same thing: he finished the book he said he was reading, they decided against the dog they were looking at, the chair he was fixing is fixed now. Something today's don't touch is still true. One number per line. If none, reply NONE.`;

/**
 * Earlier facts a newer one replaces (FERNI_SELF_RECALL). Without this, "Ferni
 * and his wife have been talking about getting a dog" kept coming back after
 * "they decided against the terrier", and he told it as current (eval,
 * 2026-10-11). Never throws: a failed check supersedes nothing.
 */
export async function supersededFacts(
  name: string,
  earlier: LedgerFact[],
  fresh: string[],
  ask: (system: string, input: string) => Promise<string> = (sys, input) => askModel(sys, input, 0)
): Promise<LedgerFact[]> {
  const same = new Set(fresh.map((f) => f.toLowerCase()));
  const candidates = earlier.filter((f) => !same.has(f.fact.toLowerCase()));
  if (candidates.length === 0 || fresh.length === 0) return [];
  const input = `EARLIER:\n${candidates.map((f, i) => `${i + 1}. ${f.fact}`).join('\n')}\n\nTODAY:\n${fresh.map((f) => `- ${f}`).join('\n')}`;
  const reply = await ask(SUPERSEDE_PROMPT(name), input).catch((error: unknown) => {
    log.warn({ error: String(error) }, 'Supersede check failed; keeping earlier facts');
    return '';
  });
  const picked = new Set(
    (reply.match(/^\D{0,3}(\d+)\b/gm) ?? []).map((m) => Number(m.replace(/\D/g, '')))
  );
  return candidates.filter((_, i) => picked.has(i + 1));
}

async function askModel(systemInstruction: string, input: string, temperature = 0.2): Promise<string> {
  const { getGenerativeModel } = await import('../../config/generative-model.js');
  const model = await getGenerativeModel({
    model: process.env.LIFE_LEDGER_MODEL || 'gemini-3.5-flash-lite',
    systemInstruction,
    generationConfig: { temperature, maxOutputTokens: 400 },
  });
  if (!model) return '';
  return (await model.generateContent(input)).response.text().trim();
}

/**
 * The facts that don't conflict with the persona's biography. Keeps all if it
 * can't tell. Pronouns default to the persona's by name, they/them if unknown.
 */
export async function consistentWithBiography(
  name: string,
  facts: string[],
  biography: string,
  ask: (system: string, input: string) => Promise<string> = (sys, input) => askModel(sys, input, 0),
  pronouns: PersonaPronouns = getPersonaPronouns(name)
): Promise<string[]> {
  if (!biography || facts.length === 0) return facts;
  const numbered = facts.map((f, i) => `${i + 1}. ${f}`).join('\n');
  // Asked twice; a fact goes only if both answers rule it out. Over 348 stored
  // facts a single answer over-dropped one different fact each run ("his wife
  // tells him driving tired is worse"); real contradictions came back 4/4.
  const verdicts = await Promise.all(
    [0, 1].map(() =>
      ask(CONFLICT_PROMPT(name, biography, pronouns), numbered)
        .then((reply) => quotedConflicts(reply, biography))
        .catch((error: unknown) => {
          log.warn({ error: String(error) }, 'Biography check failed; keeping the facts');
          return new Set<number>();
        })
    )
  );
  return facts.filter((_, i) => !verdicts.every((v) => v.has(i + 1)));
}

/** Fact numbers ruled out with a quote that is really in the biography (two words or more). */
function quotedConflicts(reply: string, biography: string): Set<number> {
  const bio = biography.toLowerCase().replace(/\s+/g, ' ');
  const conflicting = new Set<number>();
  for (const line of reply.split('\n')) {
    const m = line.match(/^\D*(\d+)\s*[|:-]\s*["“]?(.+?)["”]?\s*$/);
    const quote = m?.[2].toLowerCase().replace(/\s+/g, ' ').replace(/[."”]+$/, '');
    if (m && quote && quote.split(' ').length >= 2 && bio.includes(quote)) conflicting.add(Number(m[1]));
  }
  return conflicting;
}

/** People and pets in the caller's own memory (dynamic_entities), by name. */
export type CallerNames = (userId: string) => Promise<string[]>;

const CALLER_KINDS = /^(person|pet|animal)$/i;
export const firestoreCallerNames: CallerNames = async (userId) => {
  const { getFirestoreDb } = await import('../../utils/firestore-utils.js');
  const db = getFirestoreDb();
  if (!db) return [];
  const snap = await db.collection('bogle_users').doc(userId).collection('dynamic_entities').limit(300).get();
  return snap.docs
    .map((d) => d.data() as { name?: unknown; type?: unknown })
    .filter((e) => typeof e.name === 'string' && CALLER_KINDS.test(String(e.type)))
    .map((e) => String(e.name));
};

/**
 * Drop facts that give him one of the caller's own people or pets: 13 of the
 * 348 stored facts on 2026-10-10 were an eval caller's dog Biscuit saved as
 * Ferni's ("Ferni has a pet named Biscuit"). Only names count, not "Dad" or
 * "Cat" (the extractor capitalizes those too), and never the caller or the
 * persona himself ("Fernie").
 */
/** Capitalized but not a name ("Brother", "They"): he can have a brother or a cat of his own. */
const COMMON_NOUN =
  /^(?:(?:my |the |their )?(?:mom|mother|dad|father|parents?|brother|sister|sibling|son|daughter|kids?|child|baby|wife|husband|partner|spouse|boyfriend|girlfriend|friend|best friend|roommate|neighbou?r|boss|manager|coworker|colleague|team|grandma|grandpa|grandmother|grandfather|aunt|uncle|cousin|family|dog|cat|puppy|kitten|pet|bird|fish|doctor|teacher|therapist)|she|he|they|her|him|them|it|we|you|i)$/i;

/** With `biography` (SELF_MEMORY_OWN_FACTS), a name it gives one of his own people isn't the caller's. */
export function notTheCallers(facts: string[], callerNames: string[], personaName: string, biography = ''): string[] {
  const own = personaName.toLowerCase().slice(0, 4);
  const names = callerNames.filter(
    (n) =>
      /^[A-Z]/.test(n) &&
      !ownRules.inBiography(n, biography) &&
      !COMMON_NOUN.test(n) &&
      !/^(user|speaker|me)$/i.test(n) &&
      !n.toLowerCase().startsWith(own)
  );
  if (names.length === 0) return facts;
  const escape = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b(?:${names.map(escape).join('|')})\\b`, 'i');
  return facts.filter((f) => !re.test(f));
}

const defaultExtractor: FactExtractor = async (name, lines, pronouns = getPersonaPronouns(name)) => {
  const prompt = selfMemoryEnabled() ? SELF_MEMORY_PROMPT(name, pronouns) : EXTRACT_PROMPT(name, pronouns);
  const text = await askModel(prompt, lines.map((l) => `- ${l}`).join('\n'));
  return !text || /^none\b/i.test(text) ? [] : text.split('\n');
};

export const firestoreLedgerStore: LedgerStore = {
  async save(userId, facts) {
    const { getFirestoreDb } = await import('../../utils/firestore-utils.js');
    const db = getFirestoreDb();
    if (!db) return;
    const col = db.collection('bogle_users').doc(userId).collection('persona_told');
    const batch = db.batch();
    for (const f of facts) batch.set(col.doc(factDocId(f)), f, { merge: true });
    await batch.commit();
  },
  async recent(userId, personaId, limit) {
    const { getFirestoreDb } = await import('../../utils/firestore-utils.js');
    const db = getFirestoreDb();
    if (!db) return [];
    const snap = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('persona_told')
      .orderBy('saidAt', 'desc')
      .limit(limit * 3)
      .get();
    return snap.docs
      .map((d) => d.data() as LedgerFact & { retracted?: boolean })
      .filter((f) => f.personaId === personaId && f.retracted !== true && !f.supersededAt)
      .slice(0, limit);
  },
};

/** What a persona has told this user before, newest first. Never throws. */
export async function loadLedger(
  userId: string,
  personaId = 'ferni',
  store: LedgerStore = firestoreLedgerStore,
  limit = RECALL_LIMIT
): Promise<LedgerFact[]> {
  if (!lifeLedgerEnabled()) return [];
  return store
    .recent(userId, personaId, limit)
    .then((facts) => facts.filter((f) => !aboutToLeave(f.fact)))
    .catch((error: unknown) => {
      log.warn({ error: String(error) }, 'Life ledger not loaded');
      return [];
    });
}

/** Collects a call's replies per persona; flush() stores what was said about himself. */
export function createLedgerRecorder(
  userId: string,
  deps: {
    store?: LedgerStore;
    extract?: FactExtractor;
    now?: () => number;
    env?: Record<string, string | undefined>;
    /** The biography check's model; injected so tests need none. */
    ask?: (system: string, input: string) => Promise<string>;
    callerNames?: CallerNames;
    sessionId?: string; // the call's: a held caller's call stores nothing (MINOR_CARE writeHeld)
  } = {}
) {
  const lines = new Map<string, string[]>();
  let flushed = false;
  return {
    add(personaId: string, text: string): void {
      if (flushed || !text.trim()) return;
      const list = lines.get(personaId) ?? [];
      list.push(text.trim());
      lines.set(personaId, list);
    },
    async flush(): Promise<number> {
      if (flushed || !lifeLedgerEnabled()) return 0;
      flushed = true;
      // MINOR_CARE: the extractor can keep the caller's own details (a job, a school) as his.
      if (writeHeld(userId, deps.sessionId, deps.env)) return 0;
      const saidAt = new Date((deps.now ?? Date.now)()).toISOString();
      let saved = 0;
      for (const [personaId, said] of lines) {
        try {
          const name = personaDisplayName(personaId);
          const pronouns = getPersonaPronouns(personaId);
          const raw = await (deps.extract ?? defaultExtractor)(name, said, pronouns);
          const strict = selfMemoryEnabled(deps.env);
          const extra = strict && ownRules.ownFactsEnabled(deps.env); // SELF_MEMORY_OWN_FACTS
          const life = (strict ? lifeFactsOnly(raw, extra) : raw).filter((f) => !aboutToLeave(f));
          const grounded = groundedFacts(life, said);
          const bio = strict ? await canonText(personaId, deps.env) : '';
          const names = strict ? await (deps.callerNames ?? firestoreCallerNames)(userId).catch(() => []) : [];
          const mine = strict ? notTheCallers(grounded, names, name, extra ? bio : '') : grounded;
          const kept = extra ? mine.filter((f) => !ownRules.notInBiography(f, bio, name)) : mine;
          const own = strict ? await consistentWithBiography(name, kept, bio, deps.ask, pronouns) : kept;
          if (strict) {
            log.info({ personaId, extracted: raw.length, kept: own.length }, 'LIFE_LEDGER_SELF_MEMORY');
          }
          const facts = own.map((fact) => ({ personaId, fact, saidAt }));
          if (facts.length === 0) continue;
          const store = deps.store ?? firestoreLedgerStore;
          if (selfRecallEnabled(deps.env)) {
            const earlier = await store.recent(userId, personaId, RECALL_LIMIT * 4).catch(() => []);
            const gone = await supersededFacts(name, earlier, own, deps.ask);
            if (gone.length > 0) {
              await store.save(
                userId,
                gone.map((f) => ({ ...f, supersededAt: saidAt }))
              );
              log.info({ personaId, superseded: gone.length }, 'LIFE_LEDGER_SUPERSEDED');
            }
          }
          await store.save(userId, facts);
          saved += facts.length;
        } catch (error) {
          log.warn({ error: String(error), personaId }, 'Life ledger not saved');
        }
      }
      if (saved > 0) log.info({ facts: saved }, 'LIFE_LEDGER_SAVED');
      return saved;
    },
  };
}
