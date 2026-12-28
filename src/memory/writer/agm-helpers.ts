/**
 * Pure AGM helper functions for OntologyClaim reconciliation: span resolution,
 * transitive derivedFromIds contraction (CON), late-arrival historical insertion,
 * quarantine, and corroboration (DUP).
 *
 * @module memory/writer/agm-helpers
 */
import { type BeliefPosterior } from '../domain/belief.js';
import { type FactDomain } from '../domain/fact-domain.js';
import {
  buildProvenanceSpan,
  isValidProvenanceSpan,
  type DoubtMemDecision,
  type ProvenanceSourceKind,
  type ProvenanceSpan,
} from '../domain/provenance.js';
import {
  FACT_VERSION,
  valueKey,
  type AgmOperation,
  type EpistemicState,
  type FactAttribute,
  type FactProvenance,
  type FactSource,
  type OntologyClaim,
} from '../facts/fact.js';
import { isCurrent } from '../facts/facts-store.js';

export type AgmOpOutcome =
  'add' | 'update' | 'noop' | 'history' | 'quarantine' | 'contest' | 'retract';

export interface AgmTransition {
  readonly writes: readonly OntologyClaim[];
  readonly op: AgmOpOutcome;
  readonly agmOp: AgmOperation;
  readonly fact: OntologyClaim;
  readonly duplicate: boolean;
  readonly contractedIds?: readonly string[];
}

export interface AgmAssertInput {
  readonly id: string;
  readonly subjectId: string;
  readonly attribute: FactAttribute;
  readonly value: string;
  readonly validFrom: string | null;
  readonly validTo?: string | null;
  readonly source: FactSource;
  readonly sourceEpisodeId: string | null;
  readonly confidence?: number;
  readonly sensitive: boolean;
  readonly scope: readonly string[];
  readonly derivedFromIds: readonly string[];
  readonly sourceRefs?: readonly string[];
  /** Life domain for the new claim; absent while FACT_DOMAIN is off. */
  readonly domain?: FactDomain;
  readonly span: ProvenanceSpan;
  readonly gate: Exclude<DoubtMemDecision, { decision: 'reject' }>;
  readonly now: string;
  readonly peers: readonly OntologyClaim[];
}

export interface AgmRetractInput {
  readonly subjectId: string;
  readonly attribute: FactAttribute;
  readonly value: string;
  readonly targetClaimId?: string;
  readonly now: string;
  readonly allClaims: readonly OntologyClaim[];
}

const ms = (iso: string): number => Date.parse(iso);
export const laterOf = (a: string, b: string | null): string =>
  b !== null && ms(b) > ms(a) ? b : a;
export const unique = (items: readonly string[]): string[] => [...new Set(items)];
const SOURCE_TO_SPAN_KIND: Readonly<Record<FactSource, ProvenanceSourceKind>> = {
  after_call: 'after_call_summary',
  live_tool: 'live_tool',
  onboarding: 'onboarding',
  manual: 'app_correction',
  deep_extraction: 'consolidation',
  dynamic_facts: 'backfill',
  world_facts: 'backfill',
};

/** Resolves a proposal's ProvenanceSpan from explicit input or legacy provenance/source fields. */
export function resolveProposalSpan(input: {
  readonly provenanceSpan?: ProvenanceSpan;
  readonly provenance: FactProvenance;
  readonly source: FactSource;
  readonly sourceEpisodeId?: string | null;
  readonly nowIso: string;
}): ProvenanceSpan | null {
  if (input.provenanceSpan !== undefined) {
    return isValidProvenanceSpan(input.provenanceSpan) ? input.provenanceSpan : null;
  }
  const sourceKind = SOURCE_TO_SPAN_KIND[input.source];
  if (input.provenance === 'persona_canon') {
    return buildProvenanceSpan({
      speaker: 'persona',
      sourceKind,
      utteredAt: input.nowIso,
      kind: 'claim',
      sessionId: input.sourceEpisodeId ?? null,
    });
  }
  if (input.provenance === 'user_said') {
    return buildProvenanceSpan({
      speaker: 'caller',
      sourceKind,
      utteredAt: input.nowIso,
      kind: 'evidence',
      sessionId: input.sourceEpisodeId ?? null,
    });
  }
  return buildProvenanceSpan({
    speaker: 'system_inference',
    sourceKind,
    utteredAt: input.nowIso,
    kind: 'claim',
    sessionId: input.sourceEpisodeId ?? null,
  });
}

function findTransitiveDependents(
  allClaims: readonly OntologyClaim[],
  rootIds: ReadonlySet<string>
): Set<string> {
  const contracted = new Set<string>(rootIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of allClaims) {
      if (c.forgottenAt !== null || c.epistemicState === 'retracted' || contracted.has(c.id)) {
        continue;
      }
      if (c.derivedFromIds.some((dep) => contracted.has(dep))) {
        contracted.add(c.id);
        grew = true;
      }
    }
  }
  return contracted;
}

/** Pure AGM CON transition: retracts matched target claim(s) and transitive derivedFromIds dependents. */
export function computeAgmContract(input: AgmRetractInput): AgmTransition | null {
  const key = valueKey(input.value);
  const matches = input.targetClaimId
    ? input.allClaims.filter((c) => c.id === input.targetClaimId && c.forgottenAt === null)
    : input.allClaims.filter(
        (c) =>
          c.forgottenAt === null &&
          c.subjectId === input.subjectId &&
          c.attribute === input.attribute &&
          valueKey(c.value) === key
      );
  if (matches.length === 0) return null;
  const activeTargets = matches.filter((c) => c.epistemicState !== 'retracted');
  if (activeTargets.length === 0) {
    return {
      writes: [],
      op: 'noop',
      agmOp: 'CON',
      fact: matches[0],
      duplicate: true,
      contractedIds: [],
    };
  }
  const directIds = new Set(activeTargets.map((c) => c.id));
  const contractedIds = findTransitiveDependents(input.allClaims, directIds);
  const writes: OntologyClaim[] = input.allClaims
    .filter((c) => contractedIds.has(c.id))
    .map((c) => ({
      ...c,
      epistemicState: 'retracted',
      retractedByUser: directIds.has(c.id) ? true : c.retractedByUser,
      validTo: c.validTo ?? laterOf(input.now, c.validFrom),
      retiredAt: c.retiredAt ?? input.now,
      agmLastOp: 'CON',
      lastConfirmedAt: laterOf(input.now, c.lastConfirmedAt),
    }));
  const primary = writes.find((c) => directIds.has(c.id)) ?? writes[0];
  return {
    writes,
    op: 'retract',
    agmOp: 'CON',
    fact: primary,
    duplicate: false,
    contractedIds: [...contractedIds],
  };
}

/** Inserts a late-arriving single-valued historical claim without touching the current claim. */
export function lateInsertV2(
  claims: readonly OntologyClaim[],
  current: readonly OntologyClaim[],
  claim: OntologyClaim,
  validFrom: string,
  now: string,
  /** When a claim started holding; ONE_STORE_FIDELITY falls back to when it was learned. */
  startOf: (c: OntologyClaim) => string | null = (c) => c.validFrom
): OntologyClaim[] | null {
  const startsAfter = (c: OntologyClaim, iso: string): boolean => {
    const start = startOf(c);
    return start !== null && ms(start) > ms(iso);
  };
  if (!current.some((c) => startsAfter(c, validFrom))) return null;
  const known = claims.filter(
    (c) =>
      c.forgottenAt === null &&
      c.epistemicState !== 'quarantined' &&
      c.epistemicState !== 'retracted'
  );
  const next = known
    .filter((c) => startsAfter(c, validFrom))
    .sort((a, b) => ms(startOf(a) ?? '') - ms(startOf(b) ?? ''))[0];
  const history: OntologyClaim = {
    ...claim,
    validTo: startOf(next),
    retiredAt: now,
    supersededBy: next.id,
    epistemicState: 'superseded',
    agmLastOp: 'REV',
  };
  const trimmed = known
    .filter((c) => !isCurrent(c) && c.validTo !== null && ms(c.validTo) > ms(validFrom))
    .filter((c) => c.validFrom === null || ms(c.validFrom) < ms(validFrom))
    .map((c): OntologyClaim => ({
      ...c,
      validTo: validFrom,
      supersededBy: claim.id,
      agmLastOp: 'REV',
    }));
  return [history, ...trimmed];
}

/** Builds a new OntologyClaim skeleton for EXP or quarantine. */
export function makeClaimRecord(
  input: AgmAssertInput,
  opts: {
    readonly validTo: string | null;
    readonly provenance: 'user_said' | 'inferred';
    readonly belief: BeliefPosterior;
    readonly epistemicState: EpistemicState;
    readonly scope: readonly string[];
    readonly supersedesIds: readonly string[];
    readonly derivedFromIds: readonly string[];
  }
): OntologyClaim {
  return {
    v: FACT_VERSION,
    id: input.id,
    subjectId: input.subjectId,
    attribute: input.attribute,
    value: input.value,
    validFrom: input.validFrom,
    validTo: opts.validTo,
    learnedAt: input.now,
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: input.sourceEpisodeId ?? input.span.sessionId,
    source: input.source,
    provenance: opts.provenance,
    confidence: opts.belief.mean,
    sensitive: input.sensitive,
    forgottenAt: null,
    lastConfirmedAt: input.now,
    provenanceSpan: input.span,
    corroborations: [],
    belief: opts.belief,
    epistemicState: opts.epistemicState,
    agmLastOp: 'EXP',
    scope: opts.scope,
    supersedesIds: opts.supersedesIds,
    contradictsIds: [],
    derivedFromIds: opts.derivedFromIds,
    confirmationState: input.gate.confirmationState,
    retractedByUser: false,
    sourceRefs: unique(input.sourceRefs ?? []).slice(0, 32),
    ...(input.domain === undefined ? {} : { domain: input.domain }),
  };
}
