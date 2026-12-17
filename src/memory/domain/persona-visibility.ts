/**
 * Which persona may read which of the seven life domains: the one persona x domain
 * visibility matrix. Every reader that hands a persona something the caller said (the
 * specialist whisper bus today, memory recall next) asks this module, so there is exactly
 * one answer to "may Peter see this health fact?".
 *
 * Access levels:
 * - 'R': the persona may read the content.
 * - 'L' (let them lead): the persona may know the domain came up, never the content.
 * - 'NONE': the persona gets nothing, not even the domain.
 *
 * Unknown personas and unknown domains fail closed to 'NONE'. Pure: no I/O.
 *
 * @module memory/domain/persona-visibility
 */
import { isOntologyDomain, type OntologyDomain } from '../ontology/domain/ids.js';

export type DomainAccess = 'R' | 'L' | 'NONE';

type DomainRow = Readonly<Record<OntologyDomain, DomainAccess>>;

const ALL_NONE: DomainRow = {
  general: 'NONE',
  people: 'NONE',
  dates: 'NONE',
  health: 'NONE',
  money: 'NONE',
  practice: 'NONE',
  work: 'NONE',
};

// prettier-ignore
const VISIBILITY_MATRIX: ReadonlyMap<string, DomainRow> = new Map<string, DomainRow>([
  ['ferni',         { general: 'R', people: 'R',    dates: 'R',    health: 'L',    money: 'L',    practice: 'R',    work: 'R' }],
  ['maya-santos',   { general: 'R', people: 'NONE', dates: 'NONE', health: 'R',    money: 'NONE', practice: 'R',    work: 'NONE' }],
  ['peter-john',    { general: 'R', people: 'NONE', dates: 'NONE', health: 'NONE', money: 'R',    practice: 'NONE', work: 'R' }],
  ['alex-chen',     { general: 'R', people: 'R',    dates: 'R',    health: 'NONE', money: 'NONE', practice: 'NONE', work: 'R' }],
  ['jordan-taylor', { general: 'R', people: 'R',    dates: 'R',    health: 'NONE', money: 'R',    practice: 'NONE', work: 'R' }],
  ['nayan-patel',   { general: 'R', people: 'L',    dates: 'NONE', health: 'L',    money: 'NONE', practice: 'R',    work: 'NONE' }],
  // The legends never see the caller's life.
  ['joel-dickson', ALL_NONE],
  ['peter-lynch', ALL_NONE],
  ['john-bogle', ALL_NONE],
]);

/** The teammate a withheld domain is pointed to, named without any of its content. */
const DOMAIN_OWNER = {
  general: 'maya-santos',
  people: 'jordan-taylor',
  dates: 'alex-chen',
  health: 'maya-santos',
  money: 'peter-john',
  practice: 'nayan-patel',
  work: 'alex-chen',
} as const satisfies Readonly<Record<OntologyDomain, string>>;

export type DomainOwnerId = (typeof DOMAIN_OWNER)[OntologyDomain];

/** The persona's access to a domain; unknown persona or domain is 'NONE'. */
export function getDomainAccess(personaId: string, domain: string): DomainAccess {
  if (!isOntologyDomain(domain)) return 'NONE';
  return VISIBILITY_MATRIX.get(personaId)?.[domain] ?? 'NONE';
}

/**
 * True only when the persona may read the content of the domain. 'L' never releases
 * content: a let-them-lead domain is shown as a content-free marker or not at all.
 */
export function releasesContent(personaId: string, domain: string): boolean {
  return getDomainAccess(personaId, domain) === 'R';
}

/** The teammate who holds a domain, for a content-free "ask them" pointer. */
export function resolveDomainOwnerHint(domain: OntologyDomain): DomainOwnerId {
  return DOMAIN_OWNER[domain];
}

const MASKED_CALENDAR_LABEL = 'Appointment (busy)';

/** Calendar titles that reveal medical, therapy, financial, legal or intimate detail. */
const SENSITIVE_CALENDAR_TERMS = [
  // medical and mental health
  'doctor|clinic|hospital|urgent care|surgery|surgical|surgeon|oncolog\\w*|chemo\\w*',
  'radiation|biopsy|mri|ct scan|colonoscopy|mammogram|cardiolog\\w*|neurolog\\w*',
  'psychiatr\\w*|psycholog\\w*|therap\\w*|counsel\\w*|rehab|detox|infusion|dialysis',
  'fertility|ivf|prenatal|ob[- ]?gyn|gynecolog\\w*|urolog\\w*|dermatolog\\w*|podiatr\\w*',
  'dentist|orthodont\\w*|lab work|blood draw|blood test|pt session|sleep study|cpap',
  'mental health|aa meeting|na meeting|support group|medication check|med check',
  'prescription|hiv|std|sti|abortion|planned parenthood|intimacy|grief group|bereavement',
  // money
  'bankrupt\\w*|foreclosure|debt|tax audit|irs|collections|garnishment',
  'financial advisor|wealth management|loan modification',
  // legal and family
  'divorce|custody|mediation|alimony|probate|attorney|lawyer|criminal defense',
  'court hearing|subpoena|deposition',
].join('|');

const SENSITIVE_CALENDAR_TITLE = new RegExp(`\\bdr\\.|\\b(?:${SENSITIVE_CALENDAR_TERMS})\\b`, 'i');

const TIME_WINDOW =
  /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)(?:\s*[-–]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm))?)\b/i;

/** True when a calendar title names something sensitive. */
export function isSensitiveCalendarTitle(title: string): boolean {
  return SENSITIVE_CALENDAR_TITLE.test(title);
}

/** A sensitive title becomes "Appointment (busy)", keeping its time window if it has one. */
export function maskSensitiveCalendarTitle(title: string): string {
  if (!isSensitiveCalendarTitle(title)) return title;
  const window = TIME_WINDOW.exec(title);
  return window ? `${MASKED_CALENDAR_LABEL} at ${window[1]}` : MASKED_CALENDAR_LABEL;
}
