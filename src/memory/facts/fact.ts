/**
 * A fact / OntologyClaim: one thing Ferni knows about a person, with when it was true
 * (validFrom/validTo), when Ferni learned and retired it, strict turn-span provenance,
 * Bayesian belief posterior, epistemic state, scope, and AGM lineage.
 *
 * FACT_VERSION = 2 (OntologyClaim) is backward-compatible with v1 documents: both
 * toFact and toClaim strictly parse v2 documents and transparently upcast v1 documents
 * to OntologyClaim, while rejecting every malformed or unknown shape as null.
 *
 * @module memory/facts/fact
 */
import { isContactValueAllowed, toE164 } from '../domain/contact-data.js';
import { isSubjectId } from '../domain/subject-id.js';
import { isValidBeliefPosterior, upcastV1Belief, type BeliefPosterior } from '../domain/belief.js';
import { isFactDomain, type FactDomain } from '../domain/fact-domain.js';
import {
  isValidConfirmationState,
  isValidProvenanceSpan,
  upcastV1Provenance,
  type ConfirmationState,
  type ProvenanceSpan,
} from '../domain/provenance.js';

export const FACT_VERSION_V1 = 1;
export const FACT_VERSION = 2;

// prettier-ignore
const V1_FACT_ATTRIBUTES = ['phone', 'email_present', 'city', 'employer', 'role', 'relation',
  'birthday', 'pet', 'health_note', 'preference', 'goal', 'other'] as const;

// prettier-ignore
const V2_EXTRA_ATTRIBUTES = ['relationship_status', 'living_situation', 'school', 'money_note',
  'value', 'commitment', 'habit', 'event_state', 'coping_pattern', 'sensitivity',
  'open_predicate'] as const;

const FACT_ATTRIBUTES = [...V1_FACT_ATTRIBUTES, ...V2_EXTRA_ATTRIBUTES] as const;
export type FactAttribute = (typeof FACT_ATTRIBUTES)[number];

const V1_ATTRIBUTE_SET = new Set<string>(V1_FACT_ATTRIBUTES);
export const isV1Attribute = (a: FactAttribute): boolean => V1_ATTRIBUTE_SET.has(a);

// prettier-ignore
const FACT_SOURCES = ['deep_extraction', 'after_call', 'live_tool', 'onboarding', 'dynamic_facts',
  'world_facts', 'manual'] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

/**
 * Who the fact comes from: the person said it, or an extractor inferred it. persona_canon
 * (something Ferni or a teammate says about their own life) is never stored here: the
 * writer refuses it, as Ferni's own life stays out of the person's memory.
 */
export type FactProvenance = 'user_said' | 'inferred' | 'persona_canon';
const STORED_PROVENANCE = ['user_said', 'inferred'] as const;
type StoredProvenance = (typeof STORED_PROVENANCE)[number];

const EPISTEMIC_STATES = [
  'asserted',
  'corroborated',
  'hypothesized',
  'contested',
  'superseded',
  'retracted',
  'quarantined',
] as const;
export type EpistemicState = (typeof EPISTEMIC_STATES)[number];

const AGM_OPERATIONS = ['EXP', 'REV', 'DUP', 'CON'] as const;
export type AgmOperation = (typeof AGM_OPERATIONS)[number];

/** One value at a time: a new value replaces the old. The rest (pets, goals...) can hold several. */
const SINGLE = new Set(
  'phone email_present city employer role relation birthday relationship_status living_situation school'.split(
    ' '
  )
);
export const isSingleValued = (a: FactAttribute): boolean => SINGLE.has(a);

// prettier-ignore
export interface FactV1 {
  readonly v: typeof FACT_VERSION_V1;
  readonly id: string;
  readonly subjectId: string;
  readonly attribute: FactAttribute;
  /** At most 200 chars. A phone is E.164; email_present is 'true' or 'false', never the address. */
  readonly value: string;
  readonly validFrom: string | null; readonly validTo: string | null;
  readonly learnedAt: string; readonly retiredAt: string | null;
  readonly supersededBy: string | null; readonly sourceEpisodeId: string | null;
  readonly source: FactSource;
  /** The source's claim, not proof: user_said comes from the extracting model (by: 'caller'). */
  readonly provenance: StoredProvenance;
  readonly confidence: number; readonly sensitive: boolean;
  readonly forgottenAt: string | null; readonly lastConfirmedAt: string;
  /** Life domain, stamped at write time while FACT_DOMAIN is on; absent on older facts. */
  readonly domain?: FactDomain;
}

export interface OntologyClaim extends Omit<FactV1, 'v'> {
  readonly v: typeof FACT_VERSION;
  readonly provenanceSpan: ProvenanceSpan;
  readonly corroborations: readonly ProvenanceSpan[];
  readonly belief: BeliefPosterior;
  readonly epistemicState: EpistemicState;
  readonly agmLastOp: AgmOperation;
  readonly scope: readonly string[];
  readonly supersedesIds: readonly string[];
  readonly contradictsIds: readonly string[];
  readonly derivedFromIds: readonly string[];
  readonly confirmationState: ConfirmationState;
  readonly retractedByUser: boolean;
  readonly sourceRefs: readonly string[];
}

export type Fact = OntologyClaim;

/** The value as stored, or null if it may not be stored for this attribute. */
export function normalizeValue(attribute: FactAttribute, raw: string): string | null {
  const value = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!value || value.length > 200) return null;
  if (attribute === 'phone') return toE164(value);
  if (attribute === 'email_present') return value === 'true' || value === 'false' ? value : null;
  return isContactValueAllowed(attribute, value) ? value : null;
}

/** What two values are compared by: same fact, however it was cased or spaced. */
export const valueKey = (value: string): string => value.toLowerCase();

const ID = /^[\w:.@+-]{1,200}$/;
export const isFactId = (x: unknown): x is string => typeof x === 'string' && ID.test(x);
const SOURCE_REF =
  /^(?:dynamic_facts|world_facts|extracted_facts|summaries|open_loops|teammate_notes):[\w:.@+-]{1,200}$/;
export const isSourceRef = (x: unknown): x is string => typeof x === 'string' && SOURCE_REF.test(x);
const SCOPE_TAG = /^[\w:.-]{1,64}$/;
export const isValidScopeTag = (x: unknown): x is string =>
  typeof x === 'string' && SCOPE_TAG.test(x);

type Obj = Record<string, unknown>;
const time = (x: unknown): boolean =>
  typeof x === 'string' && x.includes('T') && !Number.isNaN(Date.parse(x));
const orNull = (x: unknown, ok: (v: unknown) => boolean): boolean => x === null || ok(x);

const V1_KEYS = (
  'v subjectId attribute value validFrom validTo learnedAt retiredAt supersededBy ' +
  'sourceEpisodeId source provenance confidence sensitive forgottenAt lastConfirmedAt'
).split(' ');

const V2_EXTRA_KEYS = (
  'provenanceSpan corroborations belief epistemicState agmLastOp scope ' +
  'supersedesIds contradictsIds derivedFromIds confirmationState retractedByUser'
).split(' ');

const V1_OPTIONAL_KEYS: readonly string[] = ['domain'];
const V2_KEYS = [...V1_KEYS, ...V2_EXTRA_KEYS];
const V2_OPTIONAL_KEYS: readonly string[] = [...V1_OPTIONAL_KEYS, 'sourceRefs'];

const isIdList = (x: unknown, max = 64): boolean =>
  Array.isArray(x) && x.length <= max && x.every((item) => isFactId(item));

const isSourceRefList = (x: unknown): boolean =>
  Array.isArray(x) && x.length <= 32 && x.every((item) => isSourceRef(item));

const isScopeList = (x: unknown): boolean =>
  Array.isArray(x) && x.length <= 16 && x.every((item) => isValidScopeTag(item));

const isCorroborations = (x: unknown): boolean =>
  Array.isArray(x) && x.length <= 8 && x.every((item) => isValidProvenanceSpan(item));

function hasValidCoreFields(o: Obj, allowedAttributes: readonly unknown[]): boolean {
  const attribute = o.attribute;
  return (
    isSubjectId(o.subjectId) &&
    allowedAttributes.includes(attribute) &&
    typeof o.value === 'string' &&
    normalizeValue(attribute as FactAttribute, o.value) === o.value &&
    orNull(o.validFrom, time) &&
    orNull(o.validTo, time) &&
    time(o.learnedAt) &&
    orNull(o.retiredAt, time) &&
    orNull(o.supersededBy, isFactId) &&
    orNull(o.sourceEpisodeId, isFactId) &&
    (FACT_SOURCES as readonly unknown[]).includes(o.source) &&
    (o.provenance === undefined ||
      (STORED_PROVENANCE as readonly unknown[]).includes(o.provenance)) &&
    typeof o.confidence === 'number' &&
    o.confidence >= 0 &&
    o.confidence <= 1 &&
    typeof o.sensitive === 'boolean' &&
    orNull(o.forgottenAt, time) &&
    time(o.lastConfirmedAt) &&
    (o.domain === undefined || isFactDomain(o.domain))
  );
}

/** Strict parser for stored v1 fact documents only; returns null for v2 or malformed shapes. */
export function toFactV1(id: string, data: unknown): FactV1 | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const o = data as Obj;
  const ok =
    Object.keys(o).every((k) => V1_KEYS.includes(k) || V1_OPTIONAL_KEYS.includes(k)) &&
    o.v === FACT_VERSION_V1 &&
    isFactId(id) &&
    hasValidCoreFields(o, V1_FACT_ATTRIBUTES);
  return ok
    ? {
        ...(o as Omit<FactV1, 'id'>),
        provenance: (o.provenance ?? 'inferred') as StoredProvenance,
        id,
      }
    : null;
}

function upcastV1ToClaim(v1: FactV1): OntologyClaim {
  const isRetired = v1.retiredAt !== null;
  return {
    ...v1,
    v: FACT_VERSION,
    provenanceSpan: upcastV1Provenance(v1.provenance, v1.source, v1.sourceEpisodeId, v1.learnedAt),
    corroborations: [],
    belief: upcastV1Belief(v1.confidence, v1.provenance),
    epistemicState: isRetired
      ? 'superseded'
      : v1.provenance === 'user_said'
        ? 'asserted'
        : 'hypothesized',
    agmLastOp: isRetired ? 'REV' : 'EXP',
    scope: [],
    supersedesIds: [],
    contradictsIds: [],
    derivedFromIds: [],
    confirmationState: 'not_required',
    retractedByUser: false,
    sourceRefs: [],
  };
}

/**
 * Strict parser for stored claim documents: accepts native v2 OntologyClaim documents
 * and backward-compatibly upcasts valid v1 Fact documents to OntologyClaim.
 */
export function toClaim(id: string, data: unknown): OntologyClaim | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const o = data as Obj;
  if (o.v === FACT_VERSION_V1) {
    const v1 = toFactV1(id, data);
    return v1 ? upcastV1ToClaim(v1) : null;
  }
  const keys = Object.keys(o);
  const ok =
    o.v === FACT_VERSION &&
    isFactId(id) &&
    V2_KEYS.every((k) => k in o) &&
    keys.every((k) => V2_KEYS.includes(k) || V2_OPTIONAL_KEYS.includes(k)) &&
    hasValidCoreFields(o, FACT_ATTRIBUTES) &&
    (STORED_PROVENANCE as readonly unknown[]).includes(o.provenance) &&
    isValidProvenanceSpan(o.provenanceSpan) &&
    isCorroborations(o.corroborations) &&
    isValidBeliefPosterior(o.belief) &&
    (EPISTEMIC_STATES as readonly unknown[]).includes(o.epistemicState) &&
    (AGM_OPERATIONS as readonly unknown[]).includes(o.agmLastOp) &&
    isScopeList(o.scope) &&
    isIdList(o.supersedesIds) &&
    isIdList(o.contradictsIds) &&
    isIdList(o.derivedFromIds) &&
    isValidConfirmationState(o.confirmationState) &&
    typeof o.retractedByUser === 'boolean' &&
    (o.sourceRefs === undefined || isSourceRefList(o.sourceRefs));
  return ok
    ? ({
        ...(o as Omit<OntologyClaim, 'id' | 'sourceRefs'>),
        sourceRefs: Array.isArray(o.sourceRefs) ? (o.sourceRefs as readonly string[]) : [],
        id,
      } as OntologyClaim)
    : null;
}

/** A stored document as a Fact (OntologyClaim), upcasting v1 docs and rejecting bad shapes. */
export function toFact(id: string, data: unknown): Fact | null {
  return toClaim(id, data);
}
