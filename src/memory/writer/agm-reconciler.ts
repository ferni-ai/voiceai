/**
 * Pure AGM belief-revision reconciler for OntologyClaim (FACT_VERSION = 2).
 *
 * Implements formal EXP / REV / DUP / CON transitions over already-fetched claims with
 * zero storage or vendor imports. Non-Recovery invariant: AGM CON (in agm-helpers.ts)
 * contracts target claims and transitive derivedFromIds dependents; subsequent EXP/REV
 * creates a fresh claim ID and never restores previously contracted dependents.
 *
 * @module memory/writer/agm-reconciler
 */
import {
  contestBelief,
  corroborateBelief,
  initialBelief,
  shouldContestConflict,
  type BeliefPosterior,
} from '../domain/belief.js';
import { flagOn } from '../../config/env-flag.js';
import type { DoubtMemDecision, ProvenanceSpan } from '../domain/provenance.js';
import {
  isSingleValued,
  valueKey,
  type EpistemicState,
  type OntologyClaim,
} from '../facts/fact.js';
import { isCurrent } from '../facts/facts-store.js';
import {
  laterOf,
  lateInsertV2,
  makeClaimRecord,
  unique,
  type AgmAssertInput,
  type AgmTransition,
} from './agm-helpers.js';

const isEvidenceFrom = (span: ProvenanceSpan, speaker: ProvenanceSpan['speaker']): boolean =>
  span.kind === 'evidence' && span.speaker === speaker;

/**
 * ONE_STORE_FIDELITY: the caller's own words for a value held as inferred make it theirs
 * ("you said"); never the reverse. Empty when nothing changes.
 */
function callersWordsOver(
  held: OntologyClaim,
  span: ProvenanceSpan
): Partial<Pick<OntologyClaim, 'provenance' | 'provenanceSpan'>> {
  const theirs = held.provenance === 'inferred' && isEvidenceFrom(span, 'caller');
  return theirs && flagOn('ONE_STORE_FIDELITY')
    ? { provenance: 'user_said', provenanceSpan: span }
    : {};
}

/** A stored claim proposed again under its own key (a repeated backfill): only its words can change. */
export function computeOwnRepeat(
  held: OntologyClaim,
  value: string,
  span: ProvenanceSpan,
  gate: Pick<AgmAssertInput['gate'], 'decision'>
): { writes: readonly OntologyClaim[]; fact: OntologyClaim } {
  const same = isCurrent(held) && valueKey(held.value) === valueKey(value);
  const change = same && gate.decision === 'allow' ? callersWordsOver(held, span) : {};
  if (change.provenance === undefined) return { writes: [], fact: held };
  const fact = { ...held, ...change };
  return { writes: [fact], fact };
}

function buildDupTransition(
  same: OntologyClaim,
  input: AgmAssertInput,
  incomingBelief: BeliefPosterior,
  isDirectEvidence: boolean,
  scope: readonly string[]
): AgmTransition {
  const nextBelief = corroborateBelief(same.belief, incomingBelief.mean, isDirectEvidence);
  const staysActive =
    isDirectEvidence ||
    same.epistemicState === 'asserted' ||
    same.epistemicState === 'corroborated';
  const nextState: EpistemicState =
    same.epistemicState === 'contested'
      ? 'contested'
      : staysActive
        ? nextBelief.observationCount >= 2
          ? 'corroborated'
          : 'asserted'
        : 'hypothesized';
  const updated: OntologyClaim = {
    ...same,
    confidence: nextBelief.mean,
    lastConfirmedAt: laterOf(input.now, same.lastConfirmedAt),
    corroborations: [...same.corroborations, input.span].slice(-8),
    belief: nextBelief,
    epistemicState: nextState,
    agmLastOp: 'DUP',
    scope: unique([...same.scope, ...scope]),
    sourceRefs: unique([...same.sourceRefs, ...(input.sourceRefs ?? [])]).slice(0, 32),
    confirmationState:
      input.gate.confirmationState === 'confirmed_by_caller'
        ? 'confirmed_by_caller'
        : same.confirmationState,
    ...callersWordsOver(same, input.span),
  };
  return { writes: [updated], op: 'noop', agmOp: 'DUP', fact: updated, duplicate: false };
}

function buildQuarantineTransition(
  input: AgmAssertInput,
  incomingBelief: BeliefPosterior,
  storedProvenance: 'user_said' | 'inferred',
  scope: readonly string[],
  derivedFromIds: readonly string[]
): AgmTransition {
  const gate = input.gate as Extract<DoubtMemDecision, { decision: 'quarantine' }>;
  const key = valueKey(input.value);
  if (gate.reason === 'r5_pending_confirmation') {
    const existing = input.peers.find(
      (c) =>
        c.forgottenAt === null &&
        c.epistemicState === 'quarantined' &&
        valueKey(c.value) === key &&
        c.confirmationState === 'pending_spoken_yes'
    );
    if (existing) {
      const updated: OntologyClaim = {
        ...existing,
        lastConfirmedAt: laterOf(input.now, existing.lastConfirmedAt),
        corroborations: [...existing.corroborations, input.span].slice(-8),
        agmLastOp: 'DUP',
      };
      return { writes: [updated], op: 'quarantine', agmOp: 'DUP', fact: updated, duplicate: false };
    }
  }
  const quarantined = makeClaimRecord(input, {
    validTo: gate.expiresAt,
    provenance: storedProvenance,
    belief: incomingBelief,
    epistemicState: 'quarantined',
    scope,
    supersedesIds: [],
    derivedFromIds,
  });
  return {
    writes: [quarantined],
    op: 'quarantine',
    agmOp: 'EXP',
    fact: quarantined,
    duplicate: false,
  };
}

function buildSinglePeerTransition(
  singlePeers: readonly OntologyClaim[],
  promotedQuarantined: readonly OntologyClaim[],
  baseClaim: OntologyClaim,
  input: AgmAssertInput
): AgmTransition {
  const editedByUser = input.span.sourceKind === 'app_correction';
  const conflicts = singlePeers.filter((old) =>
    shouldContestConflict(
      {
        attribute: old.attribute,
        validFrom: old.validFrom,
        belief: old.belief,
        speaker: old.provenanceSpan.speaker,
        kind: old.provenanceSpan.kind,
      },
      {
        attribute: input.attribute,
        validFrom: input.validFrom,
        belief: baseClaim.belief,
        speaker: input.span.speaker,
        kind: input.span.kind,
        editedByUser,
      }
    )
  );
  if (conflicts.length > 0) {
    const contestedPeers = conflicts.map((old): OntologyClaim => ({
      ...old,
      epistemicState: 'contested',
      belief: contestBelief(old.belief, baseClaim.belief.mean),
      contradictsIds: unique([...old.contradictsIds, input.id]),
      agmLastOp: 'REV',
    }));
    const contestedIncoming: OntologyClaim = {
      ...baseClaim,
      epistemicState: 'contested',
      belief: contestBelief(baseClaim.belief, conflicts[0].belief.mean),
      contradictsIds: conflicts.map((old) => old.id),
      agmLastOp: 'REV',
    };
    return {
      writes: [...promotedQuarantined, ...contestedPeers, contestedIncoming],
      op: 'contest',
      agmOp: 'REV',
      fact: contestedIncoming,
      duplicate: false,
    };
  }
  const retired = singlePeers.map((old): OntologyClaim => ({
    ...old,
    validTo: laterOf(input.validFrom ?? input.now, old.validFrom),
    retiredAt: input.now,
    supersededBy: input.id,
    epistemicState: 'superseded',
    agmLastOp: 'REV',
  }));
  const revised: OntologyClaim = {
    ...baseClaim,
    supersedesIds: unique([...baseClaim.supersedesIds, ...singlePeers.map((old) => old.id)]),
    agmLastOp: 'REV',
  };
  return {
    writes: [...promotedQuarantined, ...retired, revised],
    op: 'update',
    agmOp: 'REV',
    fact: revised,
    duplicate: false,
  };
}

/** Pure AGM EXP / DUP / REV / quarantine / contest transition for an incoming claim. */
/** ONE_STORE_FIDELITY: when a claim with no validFrom started holding (when it was learned). */
const claimStart = (): ((c: OntologyClaim) => string | null) | undefined =>
  flagOn('ONE_STORE_FIDELITY') ? (c) => c.validFrom ?? c.learnedAt : undefined;

/** By the clock: `now` on an input is when the fact was learned, which is before it ended. */
const hasEnded = (validTo: string | null | undefined): validTo is string =>
  typeof validTo === 'string' && Date.parse(validTo) <= Date.now();

export function computeAgmAssert(input: AgmAssertInput): AgmTransition {
  const { span, gate, now, peers } = input;
  const key = valueKey(input.value);
  const isDirectEvidence =
    isEvidenceFrom(span, 'caller') || isEvidenceFrom(span, 'external_source');
  const incomingBelief = initialBelief({
    kind: span.kind,
    speaker: span.speaker,
    confidence: input.confidence,
    confirmed: gate.confirmationState === 'confirmed_by_caller',
  });
  const storedProvenance = isEvidenceFrom(span, 'caller') ? 'user_said' : 'inferred';
  const scope = unique([
    ...input.scope,
    ...(gate.decision === 'quarantine' ? gate.extraScope : []),
  ]);
  const derivedFromIds = unique(input.derivedFromIds);

  if (gate.decision === 'quarantine') {
    return buildQuarantineTransition(
      input,
      incomingBelief,
      storedProvenance,
      scope,
      derivedFromIds
    );
  }
  const current = peers.filter(isCurrent);
  const same = current.find((c) => valueKey(c.value) === key);
  if (same) return buildDupTransition(same, input, incomingBelief, isDirectEvidence, scope);

  const promotedQuarantined = peers
    .filter(
      (c) =>
        c.forgottenAt === null && c.epistemicState === 'quarantined' && valueKey(c.value) === key
    )
    .map((q): OntologyClaim => ({
      ...q,
      validTo: q.validTo ?? now,
      retiredAt: now,
      supersededBy: input.id,
      epistemicState: 'superseded',
      agmLastOp: 'REV',
    }));

  const baseClaim = makeClaimRecord(input, {
    validTo: input.validTo ?? null,
    provenance: storedProvenance,
    belief: incomingBelief,
    epistemicState: isDirectEvidence ? 'asserted' : 'hypothesized',
    scope,
    supersedesIds: promotedQuarantined.map((q) => q.id),
    derivedFromIds,
  });

  // ONE_STORE_FIDELITY: a fact that had already ended when it arrives (a backfilled old job) is
  // history: it is kept as it was and never retires what is true now
  if (flagOn('ONE_STORE_FIDELITY') && hasEnded(input.validTo)) {
    const past: OntologyClaim = {
      ...baseClaim,
      retiredAt: input.validTo,
      epistemicState: 'superseded',
    };
    return { writes: [past], op: 'history', agmOp: 'EXP', fact: past, duplicate: false };
  }

  if (isSingleValued(input.attribute) && input.validFrom !== null) {
    // ONE_STORE_FIDELITY: a claim with no validFrom started when it was learned, so an
    // older fact arriving late (a backfill) is history and never retires a newer one
    const late = lateInsertV2(peers, current, baseClaim, input.validFrom, now, claimStart());
    if (late) {
      return {
        writes: [...promotedQuarantined, ...late],
        op: 'history',
        agmOp: 'REV',
        fact: late[0],
        duplicate: false,
      };
    }
  }
  const singlePeers = isSingleValued(input.attribute) ? current : [];
  if (singlePeers.length > 0) {
    return buildSinglePeerTransition(singlePeers, promotedQuarantined, baseClaim, input);
  }
  return {
    writes: [...promotedQuarantined, baseClaim],
    op: 'add',
    agmOp: 'EXP',
    fact: baseClaim,
    duplicate: false,
  };
}
