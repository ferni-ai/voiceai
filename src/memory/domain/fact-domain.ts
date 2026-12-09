/**
 * Pure 7-domain fact classification and write-time stamping helpers (Wave 3, W1).
 *
 * Classifies v1 Facts, v2 OntologyClaim-shaped records, OntologyEdges,
 * OntologyHyperedges, and OntologyPredictions into the 7 canonical OntologyDomains
 * without I/O, vendor SDKs, or Firestore imports.
 *
 * @module memory/domain/fact-domain
 */

import { ONTOLOGY_DOMAINS, isOntologyDomain, type OntologyDomain } from '../ontology/domain/ids.js';
import type { OntologyEdge } from '../ontology/domain/relationship.js';
import type { OntologyHyperedge } from '../ontology/domain/hyperedge.js';
import type { OntologyPrediction } from '../ontology/domain/prediction.js';
import { isSensitiveThread } from '../recall/sensitive.js';
import { groupOf, relationOf } from './person-key.js';

export { ONTOLOGY_DOMAINS, isOntologyDomain, type OntologyDomain };

/** Structural shape matching v1 Fact and v2 OntologyClaim inputs. */
export interface ClassifiableClaimLike {
  readonly subjectId?: string;
  readonly attribute?: string;
  readonly openPredicate?: string;
  readonly value?: string;
  readonly displayText?: string;
  readonly text?: string;
  readonly validFrom?: string | null;
  readonly validTo?: string | null;
  readonly domain?: OntologyDomain;
}

export type ClassifiableRecord =
  ClassifiableClaimLike | OntologyEdge | OntologyHyperedge | OntologyPrediction;

export interface ClassifyDomainOptions {
  /** When true, trust an existing valid `domain` field before deriving from content. */
  readonly respectExistingDomain?: boolean;
}

const GENERAL_ATTRIBUTES = new Set([
  'city',
  'employer',
  'role',
  'pet',
  'phone',
  'email_present',
  'living_situation',
  'school',
]);

const PEOPLE_ATTRIBUTES = new Set(['relation', 'relationship_status']);

/** Idioms and non-sensitive phrases scrubbed before keyword classification. */
const FALSE_POSITIVE_SCRUBBERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmoney[- ]back guarantee\b/gi, 'guarantee'],
  [/\btime is money\b/gi, 'idiom'],
  [/\bon the money\b/gi, 'accurate'],
  [/\brun for (?:my|your|their|his|her|its) money\b/gi, 'competition'],
  [/\b(?:monopoly|funny|play) money\b/gi, 'game token'],
  [
    /\b(?:river|west|east|south|north|snow|fog|cloud|memory|blood|data|power|word|question)[- ]?bank\b/gi,
    'place',
  ],
  [/\bbank of (?:the )?(?:river|fog|clouds)\b/gi, 'place'],
  [/\btherapist'?s office (?:(?:holiday|christmas|summer) )?party\b/gi, 'office party'],
  [
    /\bsick (?:beat|beats|riff|solo|move|moves|trick|jump|ride|car|kicks|sneakers|joke|burn)\b/gi,
    'cool',
  ],
  [/\bhealthy (?:debate|skepticism|respect|appetite|balance|competition|margin|dose)\b/gi, 'good'],
  [/\bheart of (?:the |downtown )?(?:city|town|matter|it)\b/gi, 'center'],
  [/\b(?:change of heart|by heart|at heart|heart[- ]to[- ]heart)\b/gi, 'idiom'],
  [/\b(?:doctor of philosophy|doctor of laws|doctor of music|spin doctor|doctor who)\b/gi, 'title'],
  [/\bsleep on it\b/gi, 'think about it'],
  [/\bpain in the (?:neck|ass|butt)\b/gi, 'annoyance'],
  [
    /\b(?:basketball|soccer|football|baseball|tennis|piano|guitar|violin|band|choir|dance|swim|swimming|driving|target|batting|law|medical|dental|private|clinical) practice\b/gi,
    'activity',
  ],
  [/\b(?:practice makes perfect|in practice|best practice|best practices)\b/gi, 'habit'],
  [/\b(?:out of date|up to date|to date|dried dates|medjool dates)\b/gi, 'phrase'],
  [/\b(?:save the date|save time|save energy|save a seat|life saver)\b/gi, 'phrase'],
  [/\b(?:check[- ]in|check[- ]out|rain check|fact[- ]check|reality check)\b/gi, 'phrase'],
  [/\b(?:duck bill|playbill|wild bill)\b/gi, 'phrase'],
  [/\bwork of art\b/gi, 'art'],
];

const MONEY_PATTERN =
  /(?:\$\s?\d[\d,]*(?:\.\d+)?(?:\s?[kmb])?|\b(?:money_note|401\(?k\)?|roth|ira|hsa|heloc|mortgage|brokerage|index fund|etf|credit card|credit cards|credit score|credit limit|student loan|student loans|car note|auto loan|paycheck|paychecks|salary|salaries|take[- ]home pay|taking home|net worth|tax return|tax audit|irs|bankruptcy|foreclosure|overdraft|collections|debt|debts|loan|loans|budget|budgets|budgeting|savings|emergency fund|down payment|rent payment|behind on rent|evicted|eviction|utility bill|medical bill|medical bills|monthly bills|apr|refinance|owe|owed|owing|underwater on|spending|allowance|tuition|alimony|child support|checking account|savings account|high[- ]yield|visa|mastercard|amex|financial|finances|investing|investment|portfolio|stocks|dividend|dividends|cost of living|charges \$?\d|paid \$?\d|income|expenses|expense)\b)/i;

const HEALTH_PATTERN =
  /\b(?:health_note|therapist|therapy|psychiatrist|psychologist|counseling|counselor|oncology|oncologist|chemotherapy|chemo|radiation|biopsy|mri|ct scan|colonoscopy|mammogram|surgery|surgical|diagnosis|diagnosed|symptom|symptoms|medication|medications|prescription|antidepressant|ssri|lexapro|zoloft|prozac|adderall|ozempic|insulin|metformin|statin|dosage|a1c|hba1c|blood pressure|cholesterol|heart rate|resting hr|hrv|vo2|bmi|glucose|blood test|blood work|lab results|prenatal|fertility|ivf|migraine|migraines|insomnia|sleep apnea|cpap|hours of sleep|sleeping poorly|sleep quality|anxiety|panic attack|panic attacks|depression|depressed|adhd|ptsd|ocd|bipolar|rehab|physical therapy|meniscus|sprain|fracture|chronic pain|back pain|knee pain|allergy|allergies|asthma|diabetes|hypertension|thyroid|workout|workouts|works? out|working out|half marathon|marathon|gym|cardio|strength training|weight loss|sober|sobriety|clinic|hospital|urgent care|doctor|dentist|cardiologist|neurologist|dermatologist|ob[- ]?gyn|checkup|clean bill of health|mental health|grief|bereavement|mg)\b/i;

const PRACTICE_PATTERN =
  /\b(?:meditate|meditating|meditation|mindfulness|zazen|vipassana|breathwork|pranayama|prayer|praying|church|mosque|synagogue|temple|sunday mass|shabbat|sabbath|ramadan|lent|bible|quran|torah|bhagavad gita|dharma|buddhist|buddhism|zen|stoic|stoicism|contemplative|contemplation|spiritual|spirituality|faith|sacred|soul|mortality|legacy|meaning of life|finding meaning|core values|gratitude journal|journaling on meaning|silent retreat|yoga nidra|sangha|devotional)\b/i;

const WORK_PATTERN =
  /\b(?:deadline|deadlines|deliverable|deliverables|board deck|presentation|sprint|roadmap|q[1-4]|performance review|pip|promotion|laid off|layoff|fired|job search|job interview|resume|recruiter|client|clients|stakeholder|standup|zoom meeting|back[- ]to[- ]back meetings|calendar is packed|overbooked|overworked|\d{2}[- ]hour weeks?|workload|career|workplace|manager|boss|coworker|colleague|project launch|errand|errands|dry cleaning|mail the package|dmv|grocery run|chores|to[- ]do list|todo list|inbox|quarterly|offsite|overtime|burnout)\b/i;

const PEOPLE_PATTERN =
  /\b(?:estranged|falling out|arguing with|fight with|reconcile|reconnect with|divorce|breakup|broke up|separat(?:ed|ion)|dating|engaged|fiance|fiancee|married|co[- ]parenting|custody|caregiving|close friend|best friend|childhood friend|roommate|neighbor|ex[- ]wife|ex[- ]husband|ex[- ]partner|partner|spouse|wife|husband|boyfriend|girlfriend|sister|brother|mother|father|mom|dad|parents|son|daughter|niece|nephew|aunt|uncle|cousin|grandma|grandpa|grandmother|grandfather|in[- ]laws|mother[- ]in[- ]law|father[- ]in[- ]law|family drama|relationship)\b/i;

const DATES_PATTERN =
  /\b(?:birthday|anniversary|wedding|graduation|retirement party|office party|holiday party|baby shower|bridal shower|reunion|memorial|funeral|vacation|trip to|flying to|flight to|flights to|itinerary|honeymoon|milestone|next friday|next monday|next week|this weekend|scheduled for|calendar event|rsvp|countdown|booked tickets|hotel reservation|conference in|(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+\d{1,2}|\d{4}-\d{2}-\d{2})\b/i;

const EDGE_PEOPLE_PREDICATES = new Set(['family_of', 'friend_of', 'partner_of', 'knows']);
const EDGE_WORK_PREDICATES = new Set(['colleague_of', 'reports_to']);
const EDGE_DATE_PREDICATES = new Set([
  'preceded_by',
  'followed_by',
  'subevent_of',
  'co_occurs_with',
]);

function scrubFalsePositives(raw: string): string {
  let out = raw;
  for (const [pattern, replacement] of FALSE_POSITIVE_SCRUBBERS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function isEdgeRecord(record: ClassifiableRecord): record is OntologyEdge {
  return 'predicate' in record && 'views' in record && 'sourceId' in record && 'targetId' in record;
}

function isHyperedgeRecord(record: ClassifiableRecord): record is OntologyHyperedge {
  return 'eventConceptId' in record && 'trigger' in record && 'roles' in record;
}

function isPredictionRecord(record: ClassifiableRecord): record is OntologyPrediction {
  return 'kind' in record && 'rationale' in record && 'intervention' in record;
}

function classifyText(raw: string): OntologyDomain | null {
  if (!raw.trim()) return null;
  const text = scrubFalsePositives(raw);
  if (MONEY_PATTERN.test(text)) return 'money';
  if (HEALTH_PATTERN.test(text)) return 'health';
  if (PRACTICE_PATTERN.test(text)) return 'practice';
  if (WORK_PATTERN.test(text)) return 'work';
  if (PEOPLE_PATTERN.test(text)) return 'people';
  if (DATES_PATTERN.test(text)) return 'dates';
  const rel = relationOf(text);
  if (rel) {
    const group = groupOf(rel);
    if (group === 'family' || group === 'friend') return 'people';
    if (group === 'colleague') return 'work';
  }
  if (isSensitiveThread(text)) return 'health';
  return null;
}

function classifyClaimLike(record: ClassifiableClaimLike): OntologyDomain {
  const attribute = (record.attribute ?? '').trim().toLowerCase();
  if (attribute === 'health_note') return 'health';
  if (attribute === 'money_note') return 'money';
  if (attribute === 'birthday') return 'dates';
  if (PEOPLE_ATTRIBUTES.has(attribute)) return 'people';
  if (GENERAL_ATTRIBUTES.has(attribute)) return 'general';

  const combined = [record.openPredicate, record.value, record.displayText, record.text]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const fromText = classifyText(combined);
  if (fromText) return fromText;

  if (attribute === 'value') return 'practice';
  if (attribute === 'coping_pattern') return 'health';
  if (record.subjectId?.startsWith('person:') && attribute === 'other' && combined.length > 0) {
    return 'people';
  }
  return 'general';
}

function classifyEdge(edge: OntologyEdge): OntologyDomain {
  const text = [edge.qualifier, edge.causalMeta?.mechanism]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  const fromText = classifyText(text);
  if (fromText) return fromText;
  if (EDGE_PEOPLE_PREDICATES.has(edge.predicate)) return 'people';
  if (EDGE_WORK_PREDICATES.has(edge.predicate)) return 'work';
  if (EDGE_DATE_PREDICATES.has(edge.predicate)) return 'dates';
  if (edge.predicate === 'motivated_by') return 'practice';
  return isOntologyDomain(edge.domain) ? edge.domain : 'general';
}

function classifyHyperedge(hyperedge: OntologyHyperedge): OntologyDomain {
  const text = [hyperedge.trigger, hyperedge.summary, hyperedge.eventConceptId].join(' ');
  const fromText = classifyText(text);
  if (fromText) return fromText;
  if (hyperedge.temporal.eventDate !== null || hyperedge.cueTrigger !== undefined) return 'dates';
  return isOntologyDomain(hyperedge.domain) ? hyperedge.domain : 'general';
}

function classifyPrediction(prediction: OntologyPrediction): OntologyDomain {
  const text = [prediction.summary, prediction.rationale, prediction.intervention.framingHint].join(
    ' '
  );
  const fromText = classifyText(text);
  if (fromText) return fromText;
  return isOntologyDomain(prediction.domain) ? prediction.domain : 'general';
}

/**
 * Deterministic 7-domain classifier covering v1 Facts, v2 OntologyClaims,
 * OntologyEdges, OntologyHyperedges, and OntologyPredictions.
 */
export function classifyFactDomain(
  record: ClassifiableRecord,
  options: ClassifyDomainOptions = {}
): OntologyDomain {
  if (options.respectExistingDomain && isOntologyDomain(record.domain)) {
    return record.domain;
  }
  if (isEdgeRecord(record)) return classifyEdge(record);
  if (isHyperedgeRecord(record)) return classifyHyperedge(record);
  if (isPredictionRecord(record)) return classifyPrediction(record);
  return classifyClaimLike(record);
}

/**
 * Resolves a record's domain on read: trusts an already-stamped valid domain,
 * otherwise derives it deterministically (for legacy v1 facts written before W1).
 */
export function resolveRecordDomain(record: ClassifiableRecord): OntologyDomain {
  return classifyFactDomain(record, { respectExistingDomain: true });
}

/**
 * Write-time stamping helper gated on FACT_DOMAIN.
 * When `enabled` is false, returns the record unchanged so flag-off writes stay byte-identical.
 */
export function stampRecordDomain<T extends ClassifiableRecord>(
  record: T,
  enabled: boolean
): T | (T & { readonly domain: OntologyDomain }) {
  if (!enabled) return record;
  const domain = isOntologyDomain(record.domain) ? record.domain : classifyFactDomain(record);
  return { ...record, domain };
}
