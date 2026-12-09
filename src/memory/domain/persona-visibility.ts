/**
 * Pure persona domain visibility matrix (Wave 3, W2).
 *
 * Pins the 7-domain x persona R/L/NONE least-privilege matrix across every
 * voiceai persona and financial legend, masks sensitive calendar titles for
 * Alex (and any persona with maskSensitiveCalendarTitles), and resolves
 * content-free domain-owner hints without ever accepting or echoing record text.
 *
 * Fail-closed: any unknown persona ID or unknown domain returns 'NONE'.
 * Pure: zero I/O, zero Firestore imports, zero vendor SDKs.
 *
 * @module memory/domain/persona-visibility
 */

import { ONTOLOGY_DOMAINS, isOntologyDomain, type OntologyDomain } from '../ontology/domain/ids.js';

export type DomainAccess = 'R' | 'L' | 'NONE';

export const VISIBILITY_PERSONA_IDS = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
  'joel-dickson',
  'john-bogle',
  'peter-lynch',
  'seth',
] as const;

export type VisibilityPersonaId = (typeof VISIBILITY_PERSONA_IDS)[number];

export interface PersonaVisibilityConstraints {
  readonly maskSensitiveCalendarTitles: boolean;
  readonly allowFinancialAmounts: boolean;
  readonly allowHealthRawMetrics: boolean;
  readonly allowPeopleDetail: 'full' | 'dates_only' | 'limited' | 'none';
  readonly callSheetSliceBudgetChars: number;
}

export interface PersonaVisibilityRule {
  readonly personaId: VisibilityPersonaId;
  readonly domains: Readonly<Record<OntologyDomain, DomainAccess>>;
  readonly constraints: PersonaVisibilityConstraints;
}

type DomainRow = readonly [
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
];
type ConstraintTuple = readonly [
  boolean,
  boolean,
  boolean,
  PersonaVisibilityConstraints['allowPeopleDetail'],
  number,
];

function makeRule(
  personaId: VisibilityPersonaId,
  [general, people, dates, health, money, practice, work]: DomainRow,
  [
    maskSensitiveCalendarTitles,
    allowFinancialAmounts,
    allowHealthRawMetrics,
    allowPeopleDetail,
    callSheetSliceBudgetChars,
  ]: ConstraintTuple
): PersonaVisibilityRule {
  return {
    personaId,
    domains: { general, people, dates, health, money, practice, work },
    constraints: {
      maskSensitiveCalendarTitles,
      allowFinancialAmounts,
      allowHealthRawMetrics,
      allowPeopleDetail,
      callSheetSliceBudgetChars,
    },
  };
}

const LOCKED_ROW: DomainRow = ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'];
const LOCKED_CONSTRAINTS: ConstraintTuple = [true, false, false, 'none', 0];

/** Complete 7-domain x persona visibility matrix (spec Section 3.6). */
// prettier-ignore
export const PERSONA_VISIBILITY_MATRIX: Readonly<Record<VisibilityPersonaId, PersonaVisibilityRule>> = {
  ferni:           makeRule('ferni',         ['R', 'R',    'R',    'L',    'L',    'R',    'R'],    [false, false, false, 'full',       1200]),
  'maya-santos':   makeRule('maya-santos',   ['R', 'NONE', 'NONE', 'R',    'NONE', 'R',    'NONE'], [true,  false, true,  'none',        900]),
  'peter-john':    makeRule('peter-john',    ['R', 'NONE', 'NONE', 'NONE', 'R',    'NONE', 'R'],    [true,  true,  false, 'none',        900]),
  'alex-chen':     makeRule('alex-chen',     ['R', 'R',    'R',    'NONE', 'NONE', 'NONE', 'R'],    [true,  false, false, 'full',        900]),
  'jordan-taylor': makeRule('jordan-taylor', ['R', 'R',    'R',    'NONE', 'R',    'NONE', 'R'],    [true,  true,  false, 'dates_only',  900]),
  'nayan-patel':   makeRule('nayan-patel',   ['R', 'L',    'NONE', 'L',    'NONE', 'R',    'NONE'], [true,  false, false, 'limited',     800]),
  'joel-dickson':  makeRule('joel-dickson',  LOCKED_ROW, LOCKED_CONSTRAINTS),
  'john-bogle':    makeRule('john-bogle',    LOCKED_ROW, LOCKED_CONSTRAINTS),
  'peter-lynch':   makeRule('peter-lynch',   LOCKED_ROW, LOCKED_CONSTRAINTS),
  seth:            makeRule('seth',          LOCKED_ROW, LOCKED_CONSTRAINTS),
};

export const DEFAULT_BUSY_CALENDAR_LABEL = 'Appointment (busy)';

/** Medical, therapy, financial, legal, and intimate calendar title signals. */
const SENSITIVE_CALENDAR_TITLE_PATTERN =
  /\b(?:oncology|oncologist|chemotherapy|chemo|radiation|biopsy|mri|ct scan|colonoscopy|mammogram|cardiology|cardiologist|neurologist|psychiatry|psychiatrist|psychologist|therapist|therapy|counseling|counselor|couples counseling|marriage counseling|rehab|detox|infusion|dialysis|fertility|ivf|prenatal|ob[- ]?gyn|gynecologist|urologist|dermatologist|podiatrist|dentist|orthodontist|surgery|surgical|clinic|hospital|urgent care|lab work|blood draw|blood test|doctor|dr\.|physical therapy|pt session|sleep study|cpap|mental health|aa meeting|na meeting|support group|medication check|med check|prescription|bankruptcy|foreclosure|debt counseling|debt settlement|tax audit|irs|collections|garnishment|financial advisor|wealth management|loan modification|divorce|custody|mediation|alimony|probate|estate attorney|criminal defense|court hearing|subpoena|deposition|intimacy|hiv|std|sti|abortion|planned parenthood|grief group|bereavement)\b/i;

export interface DomainOwnerHint {
  readonly domain: OntologyDomain;
  readonly ownerPersonaId: VisibilityPersonaId;
  readonly ownerName: string;
  readonly hint: string;
}

const ownerHint = (
  domain: OntologyDomain,
  ownerPersonaId: VisibilityPersonaId,
  ownerName: string,
  hint: string
): DomainOwnerHint => ({ domain, ownerPersonaId, ownerName, hint });

const DOMAIN_OWNER_HINTS: Readonly<Record<OntologyDomain, DomainOwnerHint>> = {
  general: ownerHint('general', 'ferni', 'Ferni', 'Ferni holds your general background.'),
  people: ownerHint(
    'people',
    'ferni',
    'Ferni',
    'Ferni holds the full picture of relationships and people.'
  ),
  dates: ownerHint(
    'dates',
    'jordan-taylor',
    'Jordan',
    'Jordan handles dates, trips, and life milestones.'
  ),
  health: ownerHint('health', 'maya-santos', 'Maya', 'Maya handles health and wellness details.'),
  money: ownerHint('money', 'peter-john', 'Peter', 'Peter handles money and financial details.'),
  practice: ownerHint(
    'practice',
    'nayan-patel',
    'Nayan',
    'Nayan handles contemplation and personal practice.'
  ),
  work: ownerHint('work', 'alex-chen', 'Alex', 'Alex handles work load, calendar, and errands.'),
};

const normalizeLookupKey = (raw: string): string => raw.trim().toLowerCase();

/** Exact visibility rule for a canonical persona ID, or null (fail-closed) when unknown. */
export function getPersonaVisibilityRule(personaId: string): PersonaVisibilityRule | null {
  const key = normalizeLookupKey(personaId);
  if (!Object.hasOwn(PERSONA_VISIBILITY_MATRIX, key)) return null;
  return PERSONA_VISIBILITY_MATRIX[key as VisibilityPersonaId];
}

/** Returns 'R' | 'L' | 'NONE' for (personaId, domain). Unknown persona or domain returns 'NONE'. */
export function getPersonaDomainAccess(personaId: string, domain: string): DomainAccess {
  if (!isOntologyDomain(domain)) return 'NONE';
  const rule = getPersonaVisibilityRule(personaId);
  return rule ? rule.domains[domain] : 'NONE';
}

export interface CanReadOptions {
  /** Include 'L' (limited/hint) access as readable. Defaults to true. */
  readonly includeLimited?: boolean;
}

/** True when `personaId` may read `domain` under the visibility matrix (fail-closed). */
export function canPersonaReadDomain(
  personaId: string,
  domain: string,
  options: CanReadOptions = {}
): boolean {
  const access = getPersonaDomainAccess(personaId, domain);
  if (access === 'R') return true;
  return access === 'L' && options.includeLimited !== false;
}

export interface FilterVisibleOptions<T> extends CanReadOptions {
  /** Resolves a record's domain; defaults to reading a valid `.domain` property. */
  readonly resolveDomain?: (record: T) => OntologyDomain | undefined;
}

export interface VisibleFilterResult<T> {
  readonly visible: readonly T[];
  readonly withheldDomains: readonly OntologyDomain[];
  readonly withheldCount: number;
}

/** Filters records to only those visible to `personaId`. Missing/invalid domains fail closed. */
export function filterVisibleRecords<T>(
  personaId: string,
  records: readonly T[],
  options: FilterVisibleOptions<T> = {}
): VisibleFilterResult<T> {
  const visible: T[] = [];
  const withheldDomainSet = new Set<OntologyDomain>();
  let withheldCount = 0;

  for (const record of records) {
    const rawDomain = options.resolveDomain
      ? options.resolveDomain(record)
      : typeof record === 'object' && record !== null && 'domain' in record
        ? (record as { domain?: unknown }).domain
        : undefined;
    const domain = isOntologyDomain(rawDomain) ? rawDomain : null;
    if (domain && canPersonaReadDomain(personaId, domain, options)) {
      visible.push(record);
    } else {
      withheldCount += 1;
      if (domain) withheldDomainSet.add(domain);
    }
  }

  return {
    visible,
    withheldDomains: ONTOLOGY_DOMAINS.filter((d) => withheldDomainSet.has(d)),
    withheldCount,
  };
}

/** True when a calendar title reveals medical, therapy, financial, legal, or intimate detail. */
export const isSensitiveCalendarTitle = (title: string): boolean =>
  SENSITIVE_CALENDAR_TITLE_PATTERN.test(title);

export interface MaskCalendarOptions {
  readonly busyLabel?: string;
}

export interface MaskedCalendarTitle {
  readonly title: string;
  readonly masked: boolean;
}

/** Masks sensitive calendar titles when persona constraints require it (fail-closed if unknown). */
export function maskCalendarTitleForPersona(
  personaId: string,
  title: string,
  options: MaskCalendarOptions = {}
): MaskedCalendarTitle {
  const rule = getPersonaVisibilityRule(personaId);
  const mustMask = rule ? rule.constraints.maskSensitiveCalendarTitles : true;
  if (!mustMask || !isSensitiveCalendarTitle(title)) return { title, masked: false };
  return { title: options.busyLabel ?? DEFAULT_BUSY_CALENDAR_LABEL, masked: true };
}

export interface CalendarEventLike {
  readonly title: string;
  readonly start?: string;
  readonly end?: string;
  readonly startTime?: string;
  readonly endTime?: string;
  readonly allDay?: boolean;
}

/** Masks a calendar event's title for `personaId` while preserving its time window verbatim. */
export function maskCalendarEventForPersona<T extends CalendarEventLike>(
  personaId: string,
  event: T,
  options: MaskCalendarOptions = {}
): T & { readonly titleMasked: boolean } {
  const result = maskCalendarTitleForPersona(personaId, event.title, options);
  return { ...event, title: result.title, titleMasked: result.masked };
}

/** Content-free owner-hint resolver: names the domain owner without accepting any fact value. */
export function resolveDomainOwnerHint(
  domain: string,
  requestingPersonaId?: string
): DomainOwnerHint | null {
  if (!isOntologyDomain(domain)) return null;
  const hint = DOMAIN_OWNER_HINTS[domain];
  if (requestingPersonaId && normalizeLookupKey(requestingPersonaId) === hint.ownerPersonaId) {
    return null;
  }
  return hint;
}

/** Deduplicated, deterministic content-free owner hints for a set of withheld domains. */
export function resolveOwnerHintsForDomains(
  domains: readonly string[],
  requestingPersonaId?: string
): readonly DomainOwnerHint[] {
  const seen = new Set<OntologyDomain>();
  const hints: DomainOwnerHint[] = [];
  for (const domain of domains) {
    if (!isOntologyDomain(domain) || seen.has(domain)) continue;
    seen.add(domain);
    const hint = resolveDomainOwnerHint(domain, requestingPersonaId);
    if (hint) hints.push(hint);
  }
  return hints;
}
