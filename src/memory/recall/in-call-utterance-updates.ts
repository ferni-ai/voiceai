/**
 * Deterministic mid-call contradiction / life-update detector and slot-family matcher.
 * @module memory/recall/in-call-utterance-updates
 */
import { STOPWORDS } from '../domain/forgotten.js';
import { isCallerName } from '../domain/person-key.js';
import type { OntologyEntity } from '../ontology/domain/entity.js';
import type { EntityId } from '../ontology/domain/primitives.js';
import { asksAboutPast } from './fact-validity-recall.js';
import { resolveRedirect } from './ontology-graph-recall.js';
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
const NEGATED_UPDATE =
  /\b(?:(?:didn't|did\s+not|haven't|have\s+not|hasn't|has\s+not|never|won't|will\s+not)\s+(?:just\s+|actually\s+)?(?:quit|left|leave|resign|resigned|move|moved|start|started|switch|switched|change|changed|reschedule|rescheduled|cancel|canceled|cancelled|postpone|postponed|push|pushed|stop|stopped|give|gave)|(?:wasn't|was\s+not|weren't|were\s+not|isn't|is\s+not|aren't|are\s+not|not)\s+(?:actually\s+)?(?:being\s+|getting\s+|got\s+)?(?:moved|rescheduled|pushed\s+back|postponed|cancelled|canceled|called\s+off|quitting|leaving|moving|switching))\b/i;
const HYPOTHETICAL =
  /\b(?:if|what\s+if|imagine|suppose|wish|would|wouldn't|might|could|couldn't|should|shouldn't|thinking\s+about|wonder\s+if|wondering\s+if|maybe\s+(?:i|we)|considering|hopefully|someday|one\s+day)\b/i;
const P = String.raw`([A-Z][A-Za-z0-9&'.-]*(?:\s+(?:(?:and|of|&)\s+)?[A-Z][A-Za-z0-9&'.-]*){0,3})`;
const FP = String.raw`\b(?:I|i|I've|i've|I'm|i'm|we|We|we've|We've|we're|We're)\b`;
const RE_JOB_NEW = new RegExp(
  `${FP}\\s+(?:just\\s+)?(?:started|got|took|have)\\s+(?:a\\s+new\\s+)?(?:job|role|position)\\s+(?:at|with)\\s+${P}|${FP}[^.!?]*\\band\\s+(?:just\\s+)?(?:started|got|took)\\s+(?:a\\s+new\\s+)?(?:job|role|position)\\s+(?:at|with)\\s+${P}|${FP}\\s+(?:(?:am|are)\\s+)?(?:work|working)\\s+(?:at|for)\\s+${P}\\s+now\\b`
);
const RE_JOB_OLD_EX = new RegExp(
  `${FP}\\s+(?:(?:just\\s+)?(?:quit|left)\\s+my\\s+job\\s+at|resigned\\s+from|(?:don't|no\\s+longer)\\s+work\\s+at)\\s+${P}`
);
const RE_JOB_OLD_LEFT = new RegExp(`${FP}\\s+(?:just\\s+)?(?:quit|left)\\s+${P}`);
const RE_JOB_SWITCH = new RegExp(`${FP}\\s+(?:just\\s+)?(?:changed|switched)\\s+jobs\\b`);
const RE_MOVED = new RegExp(`${FP}\\s+(?:just\\s+)?moved\\s+(?:from\\s+${P}\\s+)?to\\s+${P}`);
const RE_LIVE_NOW = new RegExp(
  `${FP}\\s+(?:(?:am|are)\\s+)?(?:live|living)\\s+in\\s+${P}\\s+now\\b`
);
const RE_LIVE_OLD = new RegExp(`${FP}\\s+(?:don't|no\\s+longer)\\s+live\\s+in\\s+${P}`);
const RE_RESCHED_A =
  /\b(?:the|my|our)\s+([a-z][\w\s-]{2,28}?)\s+(?:was\s+|got\s+)?(?:moved|rescheduled|pushed\s+back|postponed)\s+(?:from\s+\S+\s+)?to\s+([a-z0-9][\w\s,-]{1,24})/i;
const RE_RESCHED_B =
  /\b(?:i|we)\s+(?:just\s+)?(?:rescheduled|moved|pushed\s+back|postponed)\s+(?:the|my|our)\s+([a-z][\w\s-]{2,28}?)\s+to\s+([a-z0-9][\w\s,-]{1,24})/i;
const RE_CANCEL =
  /\b(?:(?:the|my|our)\s+([a-z][\w\s-]{2,28}?)\s+(?:was\s+|got\s+)?(?:cancelled|canceled|called\s+off)\b|(?:i|we)\s+(?:just\s+)?(?:cancelled|canceled)\s+(?:the|my|our)\s+([a-z][\w\s-]{2,28}))/i;
const RE_PREF_SW =
  /\b(?:i|i've|we|we've)\s+(?:just\s+)?switched\s+(?:from\s+([a-z][\w\s-]{1,20}?)\s+)?to\s+([a-z][\w\s-]{1,24}?)(?:[.!,]|$)/i;
const RE_PREF_STOP =
  /\b(?:i|i've|we|we've)\s+(?:just\s+)?(?:stopped\s+(?:drinking|eating)|gave\s+up|don't\s+like|no\s+longer\s+like)\s+([a-z][\w\s-]{1,24}?)(?:\s+anymore)?(?:[.!,]|$)/i;
const RE_PREF_NOW = /\bactually,?\s+(?:i|we)\s+prefer\s+([a-z][\w\s-]{1,24}?)(?:[.!,]|$)/i;

const TRAIL = /(?:\s+(?:today|yesterday|tonight|now|recently|already|and|so|but)|[.!,])+$/gi;
const trimValue = (v: string | undefined): string | undefined =>
  v?.trim().replace(TRAIL, '').trim() || undefined;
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
export const otherPlaceKey = (a: string, b: string): boolean =>
  normKey(a) !== normKey(b) && PLACE_KEYS.has(normKey(a)) && PLACE_KEYS.has(normKey(b));
const wordsOf = (text: string): Set<string> =>
  new Set((text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).filter((w) => !STOPWORDS.has(w)));
export function categoryOfKey(key: string): UpdateCategory {
  const k = normKey(key);
  for (const [cat, terms] of Object.entries(SLOT_FAMILIES)) {
    if (terms.some((t) => k.includes(t))) return cat as UpdateCategory;
  }
  return 'general';
}
export function specificHintWords(
  hint: string | undefined,
  cat: UpdateCategory
): Set<string> | undefined {
  if (!hint) return undefined;
  const all = wordsOf(hint);
  if (all.size === 0 || cat === 'general') return all;
  const specific = new Set([...all].filter((w) => !SLOT_FAMILIES[cat].includes(w)));
  return specific.size > 0 ? specific : all;
}
export function matchesTargetFact(
  fact: RecallFact,
  cat: UpdateCategory,
  hints?: Set<string>
): boolean {
  const k = normKey(fact.key);
  if (cat === 'location' && k === 'current location') return false;
  const hasHint = (hints?.size ?? 0) > 0;
  const fw = hasHint ? wordsOf(`${fact.entity} ${fact.key} ${fact.value}`) : null;
  const hintHit = hints !== undefined && fw !== null && [...hints].some((w) => fw.has(w));
  if (cat === 'schedule' || cat === 'preference')
    return hasHint ? hintHit : SLOT_FAMILIES[cat].some((t) => k.includes(t));
  return (cat !== 'general' && SLOT_FAMILIES[cat].some((t) => k.includes(t))) || hintHit;
}

export function detectUtteranceUpdates(text: string): DetectedUtteranceUpdate[] {
  const t = text.trim();
  if (!t || t.endsWith('?') || (QUESTION_START.test(t) && !/\bactually\b/i.test(t))) return [];
  if (NEGATED_UPDATE.test(t) || HYPOTHETICAL.test(t) || (asksAboutPast(t) && !LIVE_CHANGE.test(t)))
    return [];
  const out: DetectedUtteranceUpdate[] = [];
  const [jNew, jOld] = [
    t.match(RE_JOB_NEW),
    t.match(RE_JOB_OLD_EX) ??
      (/\b(?:job|work|employer|company|role|position)\b/i.test(t)
        ? t.match(RE_JOB_OLD_LEFT)
        : null),
  ];
  if (jNew || jOld || RE_JOB_SWITCH.test(t))
    out.push({
      category: 'job',
      key: 'current_job',
      oldHint: trimValue(jOld?.[1]),
      newValue: trimValue(jNew?.[1] ?? jNew?.[2] ?? jNew?.[3]),
      predicate: 'works_at',
    });
  const [moved, liveNow, liveOld] = [t.match(RE_MOVED), t.match(RE_LIVE_NOW), t.match(RE_LIVE_OLD)];
  if (moved || liveNow || liveOld)
    out.push({
      category: 'location',
      key: 'home',
      oldHint: trimValue(moved?.[1] ?? liveOld?.[1]),
      newValue: trimValue(moved?.[2] ?? liveNow?.[1]),
      predicate: 'lives_in',
    });
  const [resched, cancel] = [t.match(RE_RESCHED_A) ?? t.match(RE_RESCHED_B), t.match(RE_CANCEL)];
  if (resched?.[1] && resched[2]) {
    const key = resched[1].trim();
    out.push({ category: 'schedule', key, oldHint: key, newValue: trimValue(resched[2]) });
  } else if (cancel?.[1] || cancel?.[2]) {
    const key = (cancel[1] ?? cancel[2] ?? '').trim();
    if (key) out.push({ category: 'schedule', key, oldHint: key });
  }
  const [pSw, pStop, pNow] = [t.match(RE_PREF_SW), t.match(RE_PREF_STOP), t.match(RE_PREF_NOW)];
  if (pSw || pStop || pNow)
    out.push({
      category: 'preference',
      key: 'preference',
      oldHint: trimValue(pSw?.[1] ?? pStop?.[1]),
      newValue: trimValue(pSw?.[2] ?? pNow?.[1]),
    });
  return out;
}

export function findMatchingOntologyIds(
  ont: RecallSnapshot['ontologySnapshot'],
  u: DetectedUtteranceUpdate,
  hints: Set<string> | undefined,
  sup: ReadonlyMap<string, string>
): string[] {
  if (!ont) return [];
  const byId = new Map<EntityId, OntologyEntity>(ont.entities.map((e) => [e.id, e]));
  const ids: string[] = [];
  for (const e of u.predicate ? ont.edges : []) {
    if (
      e.forgottenAt === null &&
      !sup.has(e.id) &&
      e.predicate === u.predicate &&
      resolveRedirect(byId, e.sourceId)?.type === 'self'
    ) {
      ids.push(e.id);
    }
  }
  const activeHints = u.category === 'schedule' && hints && hints.size > 0 ? [...hints] : [];
  if (activeHints.length > 0) {
    for (const h of ont.hyperedges) {
      if (
        h.forgottenAt === null &&
        !sup.has(h.id) &&
        activeHints.some((w) => wordsOf(`${h.trigger} ${h.summary}`).has(w))
      ) {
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
