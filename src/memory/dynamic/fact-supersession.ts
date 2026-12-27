/**
 * Marks remembered facts that newer facts have made untrue.
 *
 * The fact extractor sees one utterance and nothing already stored, so a
 * change never retires what it replaces: "Works as a baker at Rise and
 * Grind" stayed next to "current employer = Northwind", and asked where he
 * works now, Ferni said the bakery (memory benchmark, 2026-10-11). The two
 * rarely share a key or even an entity name ("book club" / "The book club",
 * "Relocation to Austin" / "The move"), so matching them takes a reading,
 * not a rule.
 *
 * After a call, the facts written since the last run are read against the
 * caller's older facts that could be about the same thing, and one model
 * call names the older ones a newer fact replaces. Those are marked
 * supersededAt / supersededBy, never deleted; recall leaves them out
 * (session-recall.ts). A cursor per caller covers facts whose extraction
 * finished after the call ended: they are read on the next run.
 *
 * Off by default; FACT_SUPERSESSION=on turns it on. With MEMORY_VALIDITY on
 * as well, a mark also closes the older fact: invalidAt, when it stopped
 * being true (fact-validity.ts closingTime). Still never deleted.
 *
 * @module memory/dynamic/fact-supersession
 */
import { createLogger } from '../../utils/safe-logger.js';
import { isCallerName } from '../domain/person-key.js';
import { contentWords } from '../recall/session-recall.js';
import {
  bitemporalMemoryEnabled,
  supersedeContradictingClaims,
  type BiTemporalClaim,
} from '../ontology/use-cases/bitemporal-recall.js';
import { mapDynamicFact } from '../writer/facts-dual-write.js';
import { closingTime } from './fact-validity.js';

const log = createLogger({ module: 'fact-supersession' });

export function factSupersessionEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.FACT_SUPERSESSION === 'on';
}

export interface StoredFact {
  id: string;
  entityName: string;
  key: string;
  value: string;
  extractedAt: string;
  supersededAt?: string;
  /** MEMORY_VALIDITY (fact-validity.ts): when it started and stopped being true. */
  validAt?: string;
  invalidAt?: string;
}

/** An older fact a newer one replaces; `invalidAt` only with MEMORY_VALIDITY on. */
interface SupersessionMark {
  id: string;
  by: string;
  invalidAt?: string;
}

export interface SupersessionStore {
  /** The caller's facts, newest first. */
  facts: (userId: string) => Promise<StoredFact[]>;
  markSuperseded: (userId: string, marks: SupersessionMark[], at: string) => Promise<void>;
  cursor: (userId: string) => Promise<string | undefined>;
  setCursor: (userId: string, at: string) => Promise<void>;
}

export type SupersessionLLM = (prompt: string) => Promise<string | null>;

/** Older facts read against the new ones at most, so the prompt stays small. */
const MAX_OLDER = 60;
const MAX_NEWER = 40;

/** "The book club" and "book club" are one subject; so are "User" and "Speaker". */
function subject(entity: string): string {
  const e = entity.trim().toLowerCase();
  return isCallerName(e) ? 'self' : e.replace(/^(?:the|a|an|my|their) /, '');
}

const line = (f: StoredFact) => `${f.entityName} | ${f.key.replace(/_/g, ' ')} = ${f.value}`;

/** Where they live and where they are right now (right-moment memory §5.3): one never
 * replaces the other, whatever the model replies. Whole keys, any case, space or underscore. */
const PLACE_KEYS = new Set(['home', 'current location']);
const keyOf = (f: StoredFact) =>
  f.key
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, ' ');
const otherPlace = (a: StoredFact, b: StoredFact): boolean =>
  keyOf(a) !== keyOf(b) && PLACE_KEYS.has(keyOf(a)) && PLACE_KEYS.has(keyOf(b));

/**
 * Older facts that could be about the same thing as a newer one: the same
 * subject, or a content word in common, and not the other place key (home and
 * current location). The rest can't be replaced by them.
 */
export function candidates(
  newer: readonly StoredFact[],
  older: readonly StoredFact[]
): StoredFact[] {
  const keyed = newer.map((n) => ({
    n,
    subject: subject(n.entityName),
    words: contentWords(line(n)),
  }));
  return older
    .filter((f) => {
      const words = [...contentWords(line(f))];
      return keyed.some(
        (k) =>
          !otherPlace(k.n, f) &&
          (k.subject === subject(f.entityName) || words.some((w) => k.words.has(w)))
      );
    })
    .slice(0, MAX_OLDER);
}

export function supersessionPrompt(
  newer: readonly StoredFact[],
  older: readonly StoredFact[]
): string {
  return [
    'A friend keeps notes about someone. NEWER notes were just written; OLDER notes were written before.',
    'Which OLDER notes are no longer true because a NEWER note replaces them? A note is replaced only when the same thing has changed: a job, a home, a plan, a date, a relationship, a status, what they are doing now.',
    'A newer note that adds detail, or is about something else, replaces nothing. When unsure, leave it.',
    '',
    'NEWER:',
    ...newer.map((f, i) => `N${i + 1}. ${line(f)} (${f.extractedAt.slice(0, 10)})`),
    '',
    'OLDER:',
    ...older.map((f, i) => `O${i + 1}. ${line(f)} (${f.extractedAt.slice(0, 10)})`),
    '',
    'Reply with only a JSON array of pairs, e.g. [{"older": "O3", "newer": "N1"}], or [] if none.',
  ].join('\n');
}

/** The reply's JSON array, or null when the model gave no reading (no reply, or not an array). */
function replyPairs(raw: string | null): unknown[] | null {
  try {
    const parsed: unknown = JSON.parse((raw ?? '').replace(/^```(?:json)?\s*|\s*```$/g, ''));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The (older, newer) pairs a reply names, keeping only labels that exist. */
export function parseSupersession(
  raw: string | null,
  newer: readonly StoredFact[],
  older: readonly StoredFact[]
): Array<{ id: string; by: string }> {
  const parsed = replyPairs(raw);
  if (!parsed) return [];
  const index = (
    label: unknown,
    prefix: string,
    list: readonly StoredFact[]
  ): StoredFact | undefined => {
    const m = String(label).match(new RegExp(`^${prefix}(\\d+)$`));
    return m ? list[Number(m[1]) - 1] : undefined;
  };
  const marks = new Map<string, string>();
  for (const p of parsed as Array<{ older?: unknown; newer?: unknown }>) {
    const o = index(p.older, 'O', older);
    const n = index(p.newer, 'N', newer);
    if (o && n && !otherPlace(o, n)) marks.set(o.id, n.id);
  }
  return [...marks].map(([id, by]) => ({ id, by }));
}

/** The marks with when each older fact stopped being true (MEMORY_VALIDITY). */
function closed(
  marks: Array<{ id: string; by: string }>,
  facts: readonly StoredFact[]
): SupersessionMark[] {
  const byId = new Map(facts.map((f) => [f.id, f]));
  return marks.map((m) => {
    const [older, newer] = [byId.get(m.id), byId.get(m.by)];
    return older && newer ? { ...m, invalidAt: closingTime(older, newer) } : m;
  });
}

/** True for a key that holds one value at a time (home, employer), as the facts store reads it. */
const singleValued = (f: StoredFact): boolean =>
  mapDynamicFact({ entityName: f.entityName, key: f.key, value: f.value }, '', f.id).op ===
  'update';

/**
 * BITEMPORAL_MEMORY_ENGINE: when the model gave no reading, the older facts a
 * newer one replaces, for keys that hold one value only. A key that can hold
 * several (siblings, likes) is left alone, and a newer fact is never marked:
 * each is read against the older facts alone. A newer fact that is already
 * closed, or began before the older one, replaces nothing
 * (supersedeContradictingClaims). The first newer fact to replace an older
 * one closes it.
 */
function deterministicBiTemporalMarks(
  newer: readonly StoredFact[],
  older: readonly StoredFact[]
): Array<{ id: string; by: string }> {
  const toClaim = (f: StoredFact): BiTemporalClaim => ({
    id: f.id,
    subjectKey: subject(f.entityName),
    predicate: keyOf(f),
    value: f.value,
    text: line(f),
    validFrom: f.validAt ?? f.extractedAt,
    validTo: f.invalidAt ?? f.supersededAt ?? null,
    recordedAt: f.extractedAt,
    confidence: 1,
  });
  const claims = older.filter(singleValued).map(toClaim);
  const marks = new Map<string, string>();
  const oldestFirst = [...newer].sort((a, b) => a.extractedAt.localeCompare(b.extractedAt));
  for (const n of oldestFirst.filter(singleValued)) {
    const { supersededIds } = supersedeContradictingClaims(claims, toClaim(n), n.extractedAt);
    for (const id of supersededIds) if (!marks.has(id)) marks.set(id, n.id);
  }
  return [...marks].map(([id, by]) => ({ id, by }));
}

/**
 * Reads the facts written since the last run against older ones and marks
 * those replaced. `since` stands in for a missing cursor (the first run):
 * facts from the call that just ended. `validity` (MEMORY_VALIDITY) also
 * closes each replaced fact. Returns how many were marked.
 */
export async function supersedeNewFacts(
  userId: string,
  deps: {
    store: SupersessionStore;
    llm: SupersessionLLM;
    since: Date;
    now?: Date;
    validity?: boolean;
  }
): Promise<number> {
  const { store } = deps;
  const cursor = (await store.cursor(userId)) ?? deps.since.toISOString();
  const live = (await store.facts(userId)).filter((f) => !f.supersededAt && f.extractedAt);
  const newer = live.filter((f) => f.extractedAt > cursor).slice(0, MAX_NEWER);
  if (newer.length === 0) return 0;
  const oldestNew = newer.reduce(
    (m, f) => (f.extractedAt < m ? f.extractedAt : m),
    newer[0]!.extractedAt
  );
  const older = candidates(
    newer,
    live.filter((f) => f.extractedAt < oldestNew)
  );
  const latest = newer.reduce((m, f) => (f.extractedAt > m ? f.extractedAt : m), cursor);
  if (older.length > 0) {
    const reply = await deps.llm(supersessionPrompt(newer, older));
    // A reply that leaves a fact out is a reading that keeps it open; the deterministic
    // pass stands in only when there is no reading at all.
    const read =
      replyPairs(reply) === null && bitemporalMemoryEnabled()
        ? deterministicBiTemporalMarks(newer, older)
        : parseSupersession(reply, newer, older);
    const marks = deps.validity ? closed(read, [...newer, ...older]) : read;
    if (marks.length > 0) {
      await store.markSuperseded(userId, marks, (deps.now ?? new Date()).toISOString());
      log.info(
        {
          userId: userId.slice(0, 8),
          marked: marks.length,
          newer: newer.length,
          older: older.length,
        },
        'Facts superseded'
      );
    }
    await store.setCursor(userId, latest);
    return marks.length;
  }
  await store.setCursor(userId, latest);
  return 0;
}
