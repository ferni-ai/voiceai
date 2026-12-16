/**
 * Canonical 12-domain life taxonomy and cross-subsystem domain normalizer.
 * Pure domain module: zero Firestore or env-flag imports.
 *
 * @module memory/ontology/domain/canonical-domains
 */

import type { OntologyDomain } from './ids.js';

const CANONICAL_LIFE_DOMAINS = [
  'people',
  'work_career',
  'health_energy',
  'money_finance',
  'goals_habits',
  'time_calendar',
  'home_family',
  'learning_growth',
  'decisions_strategy',
  'travel_logistics',
  'admin_legal',
  'inner_life',
] as const;

export type CanonicalLifeDomain = (typeof CANONICAL_LIFE_DOMAINS)[number];
const CANONICAL_SET: ReadonlySet<string> = new Set(CANONICAL_LIFE_DOMAINS);
const isCanonicalLifeDomain = (v: unknown): v is CanonicalLifeDomain =>
  typeof v === 'string' && CANONICAL_SET.has(v);

const CANONICAL_TO_ONTOLOGY_DOMAIN: Readonly<Record<CanonicalLifeDomain, OntologyDomain>> = {
  people: 'people',
  work_career: 'work',
  health_energy: 'health',
  money_finance: 'money',
  goals_habits: 'practice',
  time_calendar: 'dates',
  home_family: 'people',
  learning_growth: 'practice',
  decisions_strategy: 'work',
  travel_logistics: 'dates',
  admin_legal: 'general',
  inner_life: 'general',
};

const PERSONA_CANONICAL_DOMAINS: Readonly<Record<string, readonly CanonicalLifeDomain[]>> = {
  ferni: CANONICAL_LIFE_DOMAINS,
  'alex-chen': ['work_career', 'decisions_strategy', 'time_calendar', 'goals_habits', 'people'],
  'maya-santos': ['inner_life', 'people', 'home_family', 'health_energy', 'goals_habits'],
  'jordan-taylor': ['health_energy', 'goals_habits', 'time_calendar', 'inner_life'],
  'nayan-patel': ['learning_growth', 'decisions_strategy', 'work_career', 'inner_life'],
  'peter-john': ['people', 'home_family', 'inner_life', 'learning_growth'],
  'joel-dickson': ['money_finance', 'decisions_strategy', 'admin_legal', 'goals_habits'],
  'john-bogle': ['money_finance', 'decisions_strategy', 'goals_habits'],
};

const ALIAS_GROUPS: ReadonlyArray<readonly [CanonicalLifeDomain, string]> = [
  [
    'people',
    'people person person_mentioned relationship relationships social connection communication superhuman-communication difficult-conversations social-events community dating divorce boundaries telephony',
  ],
  [
    'work_career',
    'work career ceo-coaching productivity projects workflows workflow-mastery email-intelligence commitment-tracking task tasks commitment focus_commitments',
  ],
  [
    'health_energy',
    'health wellness sleep sleep_hrv energy exercise physical_health mental_health stress capacity-monitoring burnout-recovery meal-planning chronic-conditions body-relationship sobriety wellbeing_checkin',
  ],
  [
    'money_finance',
    'money finance finances financial financial_stability investment market commerce',
  ],
  [
    'goals_habits',
    'practice habit habits habit_durability goal goals routines procrastination perfectionism milestone milestones milestone-mastery life-planning dream-tracking dreams',
  ],
  [
    'time_calendar',
    'dates calendar scheduling event-intelligence time_of_day day_of_week seasonal-awareness',
  ],
  [
    'home_family',
    'home family smart-home lifx-lights caregiver new-parent blended-family environment',
  ],
  [
    'learning_growth',
    'learning education growth personal_growth personal-growth quiet-growth creativity creative books podcasts video curiosity research information',
  ],
  [
    'decisions_strategy',
    'decision decisions life-thesis life-synthesis pattern-mastery pattern-analytics planning insights intelligence',
  ],
  ['travel_logistics', 'travel transportation ride-links vehicle concierge local-search weather'],
  ['admin_legal', 'legal-admin legaladmin documents webhooks simple-utilities'],
  [
    'inner_life',
    'general self mind mood emotion emotional selfcare self_care self-compassion presence contemplative-practice spirituality meaning wisdom grief anger shame life-transitions second-chances coaching-support coaching personal leisure fun play giving legacy lifestyle entertainment games music crisis trauma-support memory awareness behavior proactive profile trust other',
  ],
];

const EXACT_ALIAS_MAP: ReadonlyMap<string, CanonicalLifeDomain> = new Map(
  ALIAS_GROUPS.flatMap(([domain, list]) => list.split(' ').map((k) => [k, domain] as const))
);

const FALLBACK_PATTERNS: ReadonlyArray<readonly [RegExp, CanonicalLifeDomain]> = [
  [/sleep|health|medic|fitness|diet|nutrit|workout|burnout|energy|stress|well/, 'health_energy'],
  [/money|financ|budget|invest|bank|bill|tax|debt|subscri|plaid|spend/, 'money_finance'],
  [
    /work|career|job|boss|manager|project|task|email|inbox|ceo|leader|meeting|commit/,
    'work_career',
  ],
  [/calen|schedul|date|remind|alarm|time|deadline|appoint/, 'time_calendar'],
  [/family|home|house|kid|child|parent|spouse|chore|smart.?home/, 'home_family'],
  [/friend|people|person|contact|relat|social|partner|comm|message|call|boundar/, 'people'],
  [/habit|goal|routine|streak|procrast|milestone|dream/, 'goals_habits'],
  [/decis|strateg|thesis|pattern|analyt|review|insight/, 'decisions_strategy'],
  [/travel|flight|hotel|ride|commut|trip|errand|concierg|vehicle|place/, 'travel_logistics'],
  [/learn|book|study|skill|creativ|curios|research|podcast|educat/, 'learning_growth'],
  [/legal|doc|contract|warrant|expir|admin|insur|estate/, 'admin_legal'],
];

/** Normalize any subsystem domain/category string to one of the 12 canonical life domains. */
export function normalizeToCanonicalDomain(raw: string | null | undefined): CanonicalLifeDomain {
  if (!raw || typeof raw !== 'string') return 'inner_life';
  const trimmed = raw.trim().toLowerCase();
  if (isCanonicalLifeDomain(trimmed)) return trimmed;
  const underscored = trimmed.replace(/[-\s]+/g, '_');
  const compact = trimmed.replace(/[^a-z0-9]/g, '');
  const exact =
    EXACT_ALIAS_MAP.get(trimmed) ??
    EXACT_ALIAS_MAP.get(underscored) ??
    EXACT_ALIAS_MAP.get(compact);
  if (exact) return exact;
  if (isCanonicalLifeDomain(underscored)) return underscored;
  return FALLBACK_PATTERNS.find(([re]) => re.test(trimmed))?.[1] ?? 'inner_life';
}

/** Project any subsystem domain string onto one of the 7 W1 `OntologyDomain`s. */
export function toOntologyDomain(raw: string | null | undefined): OntologyDomain {
  return CANONICAL_TO_ONTOLOGY_DOMAIN[normalizeToCanonicalDomain(raw)];
}

/** True if `personaId` has W1 visibility over the given domain (Ferni sees all). */
export function personaCanSeeDomain(personaId: string, rawDomain: string): boolean {
  const allowed = PERSONA_CANONICAL_DOMAINS[personaId] ?? PERSONA_CANONICAL_DOMAINS.ferni;
  return allowed.includes(normalizeToCanonicalDomain(rawDomain));
}
