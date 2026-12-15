/**
 * Deterministic mid-call contradiction / life-update detector and slot-family matcher.
 * Pure, synchronous, zero network calls, zero PII logging.
 *
 * @module memory/recall/in-call-utterance-updates
 */

import { STOPWORDS } from '../domain/forgotten.js';
import { isCallerName } from '../domain/person-key.js';
import { asksAboutPast } from './fact-validity-recall.js';
import type { RecallFact, RecallSnapshot } from './session-recall.js';

export type UpdateCategory =
  'job' | 'location' | 'schedule' | 'preference' | 'relationship' | 'general';

export interface InCallSupersessionEntry {
  readonly supersededFactId?: string;
  readonly supersededOntologyId?: string;
  readonly invalidAt: string;
  readonly replacement?: RecallFact;
  readonly category: UpdateCategory;
}

export interface InCallFactUpdate {
  readonly entity: string;
  readonly key: string;
  readonly value: string;
  readonly confidence?: number;
  readonly category?: UpdateCategory;
  readonly supersedesFactId?: string;
  readonly supersedesOntologyId?: string;
}

export interface DetectedUtteranceUpdate {
  readonly category: UpdateCategory;
  readonly key: string;
  readonly oldHint?: string;
  readonly newValue?: string;
  readonly predicate?: string;
}

const PLACE_KEYS = new Set(['home', 'current location']);
const SLOT_FAMILIES: Record<Exclude<UpdateCategory, 'general'>, readonly string[]> = {
  job: 'job employer work company career role position occupation works'.split(' '),
  location: 'home city residence lives living address hometown neighborhood'.split(' '),
  schedule: 'deadline schedule appointment meeting interview trip flight date event'.split(' '),
  preference: 'favorite prefer preference likes diet drink food hobby'.split(' '),
  relationship: 'partner spouse boyfriend girlfriend husband wife relationship status'.split(' '),
};

const QUESTION_START = /^(?:what|where|when|who|why|how|did|do|does|was|were|have|has|is|are)\b/i;
const LIVE_CHANGE =
  /\b(?:now|anymore|moved|quit|left|switched|rescheduled|cancelled|canceled|started|stopped|changed)\b/i;
const RE_JOB_NEW =
  /\b(?:started|got|took|have)\s+(?:a\s+new\s+)?(?:job|role|position)\s+(?:at|with)\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,3})|\b(?:i\s+work|i'm\s+working|working)\s+(?:at|for)\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,3})\s+now\b/i;
const RE_JOB_OLD =
  /\b(?:quit|left|resigned\s+from|don't\s+work\s+at|no\s+longer\s+work\s+at)\s+(?:my\s+job\s+at\s+)?([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,3})/i;
const RE_MOVED =
  /\b(?:i|we)\s+(?:just\s+)?moved\s+(?:from\s+([A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?)\s+)?to\s+([A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?)/i;
const RE_LIVE_NOW = /\b(?:i|we)\s+live\s+in\s+([A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?)\s+now\b/i;
const RE_LIVE_OLD = /\b(?:don't|no\s+longer)\s+live\s+in\s+([A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)?)/i;
const RE_RESCHED_A =
  /\b(?:the|my|our)\s+([a-z][\w\s-]{2,28}?)\s+(?:was\s+|got\s+)?(?:moved|rescheduled|pushed\s+back|postponed)\s+(?:from\s+\S+\s+)?to\s+([a-z0-9][\w\s,-]{1,24})/i;
const RE_RESCHED_B =
  /\b(?:rescheduled|moved|pushed\s+back|postponed)\s+(?:the|my|our)\s+([a-z][\w\s-]{2,28}?)\s+to\s+([a-z0-9][\w\s,-]{1,24})/i;
const RE_CANCEL =
  /\b(?:(?:the|my|our)\s+([a-z][\w\s-]{2,28}?)\s+(?:was\s+|got\s+)?(?:cancelled|canceled|called\s+off)\b|(?:cancelled|canceled)\s+(?:the|my|our)\s+([a-z][\w\s-]{2,28}))/i;
const RE_PREF_SW =
  /\bswitched\s+(?:from\s+([a-z][\w\s-]{1,20}?)\s+)?to\s+([a-z][\w\s-]{1,24}?)(?:[.!,]|$)/i;
const RE_PREF_STOP =
  /\b(?:stopped\s+(?:drinking|eating)|gave\s+up|don't\s+like|no\s+longer\s+like)\s+([a-z][\w\s-]{1,24}?)(?:\s+anymore)?(?:[.!,]|$)/i;
const RE_PREF_NOW = /\bactually,?\s+i\s+prefer\s+([a-z][\w\s-]{1,24}?)(?:[.!,]|$)/i;

export const normKey = (key: string): string =>
  key
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, ' ');
export const factKeyOf = (f: RecallFact): string => `${f.entity}|${f.key}|${f.value}`.toLowerCase();
export const normSubject = (entity: string): string => {
  const e = entity.trim().toLowerCase();
  return isCallerName(e) || /^(?:speaker|user|me)$/i.test(e)
    ? 'self'
    : e.replace(/^(?:the|my) /, '');
};
export const otherPlaceKey = (a: string, b: string): boolean => {
  const [ka, kb] = [normKey(a), normKey(b)];
  return ka !== kb && PLACE_KEYS.has(ka) && PLACE_KEYS.has(kb);
};
const wordsOf = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).filter((w) => !STOPWORDS.has(w)));

export function categoryOfKey(key: string): UpdateCategory {
  const k = normKey(key);
  for (const [cat, terms] of Object.entries(SLOT_FAMILIES) as Array<
    [Exclude<UpdateCategory, 'general'>, readonly string[]]
  >) {
    if (terms.some((t) => k.includes(t))) return cat;
  }
  return 'general';
}

export function specificHintWords(
  hint: string | undefined,
  category: UpdateCategory
): Set<string> | undefined {
  if (!hint) return undefined;
  const all = wordsOf(hint);
  if (all.size === 0 || category === 'general') return all;
  const generic = new Set(SLOT_FAMILIES[category]);
  const specific = new Set([...all].filter((w) => !generic.has(w)));
  return specific.size > 0 ? specific : all;
}

export function matchesTargetFact(
  fact: RecallFact,
  category: UpdateCategory,
  hintWords?: Set<string>
): boolean {
  const k = normKey(fact.key);
  if (category === 'location' && k === 'current location') return false;
  const hasHint = hintWords !== undefined && hintWords.size > 0;
  const fw = hasHint ? wordsOf(`${fact.entity} ${fact.key} ${fact.value}`) : null;
  const hintHit = hintWords !== undefined && fw !== null && [...hintWords].some((w) => fw.has(w));
  if (category === 'schedule' || category === 'preference') {
    return hasHint ? hintHit : SLOT_FAMILIES[category].some((t) => k.includes(t));
  }
  return (category !== 'general' && SLOT_FAMILIES[category].some((t) => k.includes(t))) || hintHit;
}

export function detectUtteranceUpdates(text: string): DetectedUtteranceUpdate[] {
  const t = text.trim();
  if (!t || t.endsWith('?') || (QUESTION_START.test(t) && !/\bactually\b/i.test(t))) return [];
  if (asksAboutPast(t) && !LIVE_CHANGE.test(t)) return [];
  const out: DetectedUtteranceUpdate[] = [];
  const [jNew, jOld] = [t.match(RE_JOB_NEW), t.match(RE_JOB_OLD)];
  if (jNew || jOld || /\b(?:changed|switched)\s+jobs\b/i.test(t)) {
    const [oldHint, newValue] = [jOld?.[1], jNew?.[1] ?? jNew?.[2]];
    out.push({ category: 'job', key: 'current_job', oldHint, newValue, predicate: 'works_at' });
  }
  const [moved, liveNow, liveOld] = [t.match(RE_MOVED), t.match(RE_LIVE_NOW), t.match(RE_LIVE_OLD)];
  if (moved || liveNow || liveOld) {
    const [oldHint, newValue] = [moved?.[1] ?? liveOld?.[1], moved?.[2] ?? liveNow?.[1]];
    out.push({ category: 'location', key: 'home', oldHint, newValue, predicate: 'lives_in' });
  }
  const resched = t.match(RE_RESCHED_A) ?? t.match(RE_RESCHED_B);
  const cancel = t.match(RE_CANCEL);
  if (resched?.[1] && resched[2]) {
    const key = resched[1].trim();
    const newValue = resched[2].trim().replace(/[.!,]+$/, '');
    out.push({ category: 'schedule', key, oldHint: key, newValue });
  } else if (cancel) {
    const key = (cancel[1] ?? cancel[2])?.trim();
    if (key) out.push({ category: 'schedule', key, oldHint: key });
  }
  const [pSw, pStop, pNow] = [t.match(RE_PREF_SW), t.match(RE_PREF_STOP), t.match(RE_PREF_NOW)];
  if (pSw || pStop || pNow) {
    const [oldHint, newValue] = [pSw?.[1] ?? pStop?.[1], (pSw?.[2] ?? pNow?.[1])?.trim()];
    out.push({ category: 'preference', key: 'preference', oldHint, newValue });
  }
  return out;
}

export function findMatchingOntologyIds(
  ont: RecallSnapshot['ontologySnapshot'],
  u: DetectedUtteranceUpdate,
  hints: Set<string> | undefined,
  sup: ReadonlyMap<string, string>
): string[] {
  if (!ont) return [];
  const ids: string[] = u.predicate
    ? ont.edges.filter((e) => !sup.has(e.id) && e.predicate === u.predicate).map((e) => e.id)
    : [];
  if (u.category === 'schedule' && hints && hints.size > 0) {
    for (const h of ont.hyperedges) {
      if (!sup.has(h.id) && [...hints].some((w) => wordsOf(`${h.trigger} ${h.summary}`).has(w))) {
        ids.push(h.id);
      }
    }
  }
  return ids;
}

export function projectOntologyOverlay(
  ont: RecallSnapshot['ontologySnapshot'],
  sup: ReadonlyMap<string, string>
): RecallSnapshot['ontologySnapshot'] {
  if (!ont || sup.size === 0) return ont;
  const close = <
    T extends { id: string; temporal: { validTo: string | null; supersededAt: string | null } },
  >(
    x: T
  ): T =>
    sup.has(x.id)
      ? {
          ...x,
          temporal: {
            ...x.temporal,
            validTo: sup.get(x.id) ?? null,
            supersededAt: sup.get(x.id) ?? null,
          },
        }
      : x;
  return {
    entities: ont.entities,
    edges: ont.edges.map(close),
    hyperedges: ont.hyperedges.map(close),
  };
}
