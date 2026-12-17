/**
 * Which life domain a fact belongs to, decided once when the fact is written.
 *
 * Structured attributes map directly (city → general, money_note → money). Free text is
 * matched against keyword rules in a fixed order: money, health, practice, work, people,
 * dates. Words with an everyday second meaning ("Apr 12", "travel visa", "spending time",
 * "lent him my car", "soul food", "business partner") are guarded so they do not move a
 * fact to a domain with different readers.
 *
 * Fail closed: a fact the rules cannot place is `unclassified`, never `general` (which
 * every teammate reads). Readers treat the unclassified bucket as Ferni-only.
 *
 * Pure: no I/O, no flags. The writer decides whether to stamp.
 *
 * @module memory/domain/fact-domain
 */
import { ONTOLOGY_DOMAINS, type OntologyDomain } from '../ontology/domain/ids.js';
import { groupOf, relationOf } from './person-key.js';

/** The bucket for facts no rule could place. Only Ferni reads it. */
const UNCLASSIFIED = 'unclassified';

/** A stored fact's domain: one of the seven life domains, or the unclassified bucket. */
export type FactDomain = OntologyDomain | typeof UNCLASSIFIED;

const FACT_DOMAINS: readonly string[] = [...ONTOLOGY_DOMAINS, UNCLASSIFIED];

export const isFactDomain = (x: unknown): x is FactDomain =>
  typeof x === 'string' && FACT_DOMAINS.includes(x);

/** The part of a v1 fact or v2 claim the classifier reads. */
interface ClassifiableFact {
  readonly attribute: string;
  readonly value: string;
}

/** Attributes whose domain does not depend on the words in the value. */
const DOMAIN_BY_ATTRIBUTE: ReadonlyMap<string, FactDomain> = new Map<string, FactDomain>([
  ['phone', 'general'],
  ['email_present', 'general'],
  ['city', 'general'],
  ['employer', 'general'],
  ['role', 'general'],
  ['pet', 'general'],
  ['living_situation', 'general'],
  ['school', 'general'],
  ['relation', 'people'],
  ['relationship_status', 'people'],
  ['birthday', 'dates'],
  ['health_note', 'health'],
  ['money_note', 'money'],
]);

/** Where a free-text attribute lands when no keyword matches (before failing closed). */
const DOMAIN_WHEN_NO_KEYWORD: ReadonlyMap<string, FactDomain> = new Map<string, FactDomain>([
  ['value', 'practice'],
  ['coping_pattern', 'health'],
]);

/** Idioms and second meanings rewritten before the keyword rules run. */
const SCRUBBERS: ReadonlyArray<readonly [RegExp, string]> = [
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
  // A business partner is work, not a relationship.
  [/\b(?:business|law|managing|founding|senior|junior|equity|sales) partners?\b/gi, 'colleague'],
  // Software, not a customer.
  [/\b(?:email|e-mail|mail|chat|desktop|torrent|vpn|ftp|git|web) clients?\b/gi, 'app'],
  // A place, not a court of law.
  [/\b(?:basketball|tennis|volleyball|pickleball|squash|food) courts?\b/gi, 'venue'],
];

/**
 * Legal matters have no domain of their own. They fail closed to the unclassified bucket
 * (Ferni-only) rather than people, unless a money word places them first (alimony).
 */
const LEGAL_PATTERN =
  /\b(?:divorce|divorced|divorcing|custody|court|courts|courtroom|lawsuit|lawsuits|sued|suing|attorney|attorneys|lawyer|lawyers|restraining order|subpoena|deposition|probate)\b/i;

/** "Spending" followed by a stretch of time ("spending time with mom") is not money. */
const SPENDING_MONEY =
  /\b(?:over)?spending\b(?!\s+(?:(?:more|less|some|quality|extra|the|a|lots of|a lot of|so much)\s+)?(?:time|day|days|night|nights|weekend|weekends|holidays?|summer|evening|evenings|morning|mornings|afternoon|week|weeks|year|life)\b)/i;

const MONEY_PATTERN = new RegExp(
  [
    /\$\s?\d[\d,]*(?:\.\d+)?(?:\s?[kmb])?/.source,
    /\b(?:money_note|401\(?k\)?|roth|ira|hsa|heloc|mortgage|brokerage|index fund|etf|credit card|credit cards|credit score|credit limit|student loan|student loans|car note|auto loan|paycheck|paychecks|salary|salaries|take[- ]home pay|taking home|net worth|tax return|tax audit|irs|bankruptcy|foreclosure|overdraft|collections|debt|debts|loan|loans|budget|budgets|budgeting|savings|emergency fund|down payment|rent payment|behind on rent|evicted|eviction|utility bill|medical bill|medical bills|monthly bills|refinance|owe|owed|owing|underwater on|allowance|tuition|alimony|child support|checking account|savings account|high[- ]yield|mastercard|amex|financial|finances|investing|investment|portfolio|stocks|dividend|dividends|cost of living|charges \$?\d|paid \$?\d|income|expenses|expense)\b/
      .source,
    // APR only next to a percentage ("Apr 12" is a date).
    /\bapr\b(?=[^.]*\d\s?%)|\d\s?%\s?apr\b/.source,
    // Visa the card, not a travel visa.
    /\bvisa (?:card|debit|credit|bill|balance|statement|ending)\b/.source,
    SPENDING_MONEY.source,
  ].join('|'),
  'i'
);

const HEALTH_PATTERN =
  /\b(?:health_note|therapist|therapy|psychiatrist|psychologist|counseling|counselor|oncology|oncologist|chemotherapy|chemo|radiation|biopsy|mri|ct scan|colonoscopy|mammogram|surgery|surgical|diagnosis|diagnosed|symptom|symptoms|medication|medications|prescription|antidepressant|ssri|lexapro|zoloft|prozac|adderall|ozempic|insulin|metformin|statin|dosage|a1c|hba1c|blood pressure|cholesterol|heart rate|resting hr|hrv|vo2|bmi|glucose|blood test|blood work|lab results|prenatal|pregnant|pregnancy|miscarriage|fertility|ivf|migraine|migraines|insomnia|sleep apnea|cpap|hours of sleep|sleeping poorly|sleep quality|anxiety|panic attack|panic attacks|depression|depressed|adhd|ptsd|ocd|bipolar|rehab|physical therapy|meniscus|sprain|fracture|chronic pain|back pain|knee pain|allergy|allergies|asthma|diabetes|hypertension|thyroid|workout|workouts|works? out|working out|half marathon|marathon|gym|cardio|strength training|weight loss|sober|sobriety|clinic|hospital|urgent care|doctor|dentist|cardiologist|neurologist|dermatologist|ob[- ]?gyn|checkup|clean bill of health|mental health|grief|bereavement)\b|\d\s?mg\b/i;

const PRACTICE_PATTERN = new RegExp(
  [
    /\b(?:meditate|meditating|meditation|mindfulness|zazen|vipassana|breathwork|pranayama|prayer|praying|church|mosque|synagogue|temple|sunday mass|shabbat|sabbath|ramadan|bible|quran|torah|bhagavad gita|dharma|buddhist|buddhism|zen|stoic|stoicism|contemplative|contemplation|spiritual|spirituality|sacred|mortality|legacy|meaning of life|finding meaning|core values|gratitude journal|journaling on meaning|silent retreat|yoga nidra|sangha|devotional)\b/
      .source,
    // Lent the season, not "lent him my car".
    /\b(?:for|during|over|through|since|until|before|after|observing|observes|keeping) lent\b|\blenten\b|\bash wednesday\b/
      .source,
    // Faith and soul as belief, not a name ("Faith from book club") or soul food.
    /\b(?:my|our|his|her|their) (?:faith|soul)\b|\bfaith (?:community|practice|life|journey|tradition|leader)\b|\b(?:crisis|person|people) of faith\b|\bsoul[- ]searching\b/
      .source,
  ].join('|'),
  'i'
);

const WORK_PATTERN =
  /\b(?:deadline|deadlines|deliverable|deliverables|board deck|presentation|sprint|roadmap|q[1-4]|performance review|performance improvement plan|(?:on|a) pip|promotion|laid off|layoff|fired|job search|job interview|resume|recruiter|client|clients|stakeholder|standup|zoom meeting|back[- ]to[- ]back meetings|calendar is packed|overbooked|overworked|\d{2}[- ]hour weeks?|workload|career|workplace|manager|boss|coworker|colleague|project launch|errand|errands|dry cleaning|mail the package|dmv|grocery run|chores|to[- ]do list|todo list|inbox|quarterly|offsite|overtime|burnout)\b/i;

const PEOPLE_PATTERN =
  /\b(?:estranged|falling out|arguing with|fight with|reconcile|reconnect with|breakup|broke up|separat(?:ed|ion)|dating|engaged|fiance|fiancee|married|co[- ]parenting|caregiving|close friend|best friend|childhood friend|roommate|neighbor|ex[- ]wife|ex[- ]husband|ex[- ]partner|partner|spouse|wife|husband|boyfriend|girlfriend|sister|brother|mother|father|mom|dad|parents|son|daughter|niece|nephew|aunt|uncle|cousin|grandma|grandpa|grandmother|grandfather|in[- ]laws|mother[- ]in[- ]law|father[- ]in[- ]law|family drama|relationship)\b/i;

const DATES_PATTERN =
  /\b(?:birthday|anniversary|wedding|graduation|retirement party|office party|holiday party|baby shower|bridal shower|reunion|memorial|funeral|vacation|trip to|flying to|flight to|flights to|itinerary|honeymoon|milestone|next friday|next monday|next week|this weekend|scheduled for|calendar event|rsvp|countdown|booked tickets|hotel reservation|conference in|(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+\d{1,2}|\d{4}-\d{2}-\d{2})\b/i;

/**
 * First match wins. Sensitive matters come first, so a health or money fact about a third
 * party ("my sister is pregnant") stays health, and a legal matter stays unclassified;
 * neither becomes a people fact.
 */
const KEYWORD_RULES: ReadonlyArray<readonly [FactDomain, RegExp]> = [
  ['money', MONEY_PATTERN],
  ['health', HEALTH_PATTERN],
  [UNCLASSIFIED, LEGAL_PATTERN],
  ['practice', PRACTICE_PATTERN],
  ['work', WORK_PATTERN],
  ['people', PEOPLE_PATTERN],
  ['dates', DATES_PATTERN],
];

function scrub(raw: string): string {
  return SCRUBBERS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    raw
  );
}

function domainFromWords(raw: string): FactDomain | undefined {
  const text = scrub(raw);
  const rule = KEYWORD_RULES.find(([, pattern]) => pattern.test(text));
  if (rule) return rule[0];
  const relation = relationOf(text);
  const group = relation === undefined ? undefined : groupOf(relation);
  if (group === 'family' || group === 'friend') return 'people';
  if (group === 'colleague') return 'work';
  return undefined;
}

/** The domain a fact is stored under. Never 'general' by default: unplaced facts fail closed. */
export function classifyFactDomain(fact: ClassifiableFact): FactDomain {
  const attribute = fact.attribute.trim().toLowerCase();
  return (
    DOMAIN_BY_ATTRIBUTE.get(attribute) ??
    domainFromWords(fact.value) ??
    DOMAIN_WHEN_NO_KEYWORD.get(attribute) ??
    UNCLASSIFIED
  );
}
