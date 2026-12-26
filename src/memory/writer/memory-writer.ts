/**
 * The memory writer: the only writer of the facts store. It reconciles a proposed fact
 * against the stored ones in one transaction, by code (exact subject and attribute;
 * values trimmed, case-folded, phones as E.164):
 *
 * With ONTOLOGY_CLAIM_V2 off (default — byte-identical v1 behavior):
 *   ADD     nothing current says this.
 *   UPDATE  a single-valued attribute has a new value: the old fact gets validTo,
 *           retiredAt and supersededBy and is kept. Multi-valued ones (pets) add.
 *   NOOP    already known: only lastConfirmedAt moves.
 *   history a single-valued fact that arrives late (its validFrom is older than the
 *           current fact's) is stored already ended, at the next known validFrom; the
 *           current fact is left as it is.
 *
 * With ONTOLOGY_CLAIM_V2 on (FACT_VERSION = 2 / OntologyClaim):
 *   DoubtMem write-time faithfulness gate runs pre-transaction (rejects ungrounded
 *   evidence without span/URI, refuses persona_canon, quarantines speaker='callee' to
 *   errand TTL, enforces R5 confirm-before-store on high-stakes attributes).
 *   Transactional AGM reconciler delegates pure EXP / REV / DUP / CON transitions to
 *   agm-reconciler.ts and commits atomically after schema validation.
 *
 * A fact about a topic the person asked Ferni to forget is refused ('forgotten'), and
 * nothing is written while those topics can't be read. Member facts only, nothing while
 * MEMORY_FACTS is off, ids and ops in logs, never a value, name, or quote.
 *
 * @module memory/writer/memory-writer
 */
import { createHash } from 'crypto';
import type { Firestore, Transaction } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import { memoryFactsEnabled } from '../../config/memory-facts-flag.js';
import {
  evaluateWriteFaithfulness,
  isValidConfirmationState,
  type ConfirmationState,
  type DoubtMemDecision,
  type ProvenanceSpan,
} from '../domain/provenance.js';
import {
  FACT_VERSION,
  FACT_VERSION_V1,
  isFactId,
  isSingleValued,
  isSourceRef,
  isV1Attribute,
  isValidScopeTag,
  normalizeValue,
  toClaim,
  toFactV1,
  valueKey,
  type AgmOperation,
  type FactAttribute,
  type FactProvenance,
  type FactSource,
  type FactV1,
  type OntologyClaim,
} from '../facts/fact.js';
import { isPersonaSubject } from '../entity-hygiene.js';
import { recordFactRefused } from '../operations/memory-extraction-telemetry.js';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
// prettier-ignore
import { factDoc, factsQuery, getCurrentFacts, memberFacts, parseFacts } from '../facts/facts-store.js';
import { factText, isForgotten } from '../domain/forgotten.js';
import { firestoreForgottenStore } from '../adapters/firestore/forgotten-store.js';
import { createLogger } from '../../utils/safe-logger.js';
import { computeAgmContract, resolveProposalSpan, type AgmOpOutcome } from './agm-helpers.js';
import { computeAgmAssert, computeOwnRepeat } from './agm-reconciler.js';
import { factDomainField, type FactDomainField } from './fact-domain-field.js';
import { samePersonKeys, samePersonPeers } from './same-person-peers.js';

const log = createLogger({ module: 'memory-writer' });

export interface FactProposal {
  readonly subjectId: string;
  readonly attribute: FactAttribute;
  readonly value: string;
  readonly source: FactSource;
  /** Who it comes from; persona_canon is always refused. */
  readonly provenance: FactProvenance;
  /** The subject's relationship to the person, when the source stated one ("friend"). */
  readonly relationship?: string | null;
  /** Unique per proposed fact within the source, e.g. `${sessionId}:${n}`. */
  readonly sourceKey: string;
  readonly validFrom?: string | null;
  readonly validTo?: string | null;
  readonly confidence?: number;
  readonly sensitive?: boolean;
  readonly sourceEpisodeId?: string | null;
  readonly at?: Date;

  // ONTOLOGY_CLAIM_V2 fields (ignored when ONTOLOGY_CLAIM_V2 is off)
  readonly provenanceSpan?: ProvenanceSpan;
  readonly scope?: readonly string[];
  readonly derivedFromIds?: readonly string[];
  readonly sourceRefs?: readonly string[];
  readonly confirmationState?: ConfirmationState;
  readonly errandExpiresAt?: string | null;
  /** AGM action: 'assert' (default: EXP/REV/DUP) or 'retract' (CON without Recovery). */
  readonly action?: 'assert' | 'retract';
  /** Optional explicit claim ID for AGM CON retraction. */
  readonly targetClaimId?: string;
}

// prettier-ignore
type Refusal =
  | 'disabled'
  | 'not_member'
  | 'invalid'
  | 'unreadable'
  | 'forgotten'
  | 'persona'
  | 'erased'
  | 'ungrounded'
  | 'not_found';

type ProposeSuccessV1 = {
  ok: true;
  op: 'add' | 'update' | 'noop' | 'history';
  fact: FactV1;
  duplicate: boolean;
};

type ProposeSuccessV2 = {
  ok: true;
  op: AgmOpOutcome;
  agmOp: AgmOperation;
  fact: OntologyClaim;
  duplicate: boolean;
  contractedIds?: readonly string[];
};

export type ProposeResult = ProposeSuccessV1 | ProposeSuccessV2 | { ok: false; reason: Refusal };

const storedV1 = ({ id: _id, ...rest }: FactV1): Omit<FactV1, 'id'> => rest;
const storedV2 = ({ id: _id, ...rest }: OntologyClaim): Omit<OntologyClaim, 'id'> => rest;
const ms = (iso: string): number => Date.parse(iso);
const laterOf = (a: string, b: string | null): string => (b !== null && ms(b) > ms(a) ? b : a);
const isCurrentV1 = (f: FactV1): boolean =>
  f.validTo === null && f.retiredAt === null && f.forgottenAt === null;

interface StoredWrite {
  readonly id: string;
  readonly data: object;
  readonly parse: (id: string, data: unknown) => object | null;
}

/** v1 writes; a fact read from a v2 claim (FACTS_V1_READS_V2) goes back as that claim, never as v1. */
const v1Writes = (facts: readonly FactV1[], seen?: V2Seen): StoredWrite[] =>
  facts.map((f) => {
    const claim = seen?.get(f.id);
    return claim
      ? { id: f.id, data: storedV2(claimWithV1Change(claim, f)), parse: toClaim }
      : { id: f.id, data: storedV1(f), parse: toFactV1 };
  });

/** Writes only if every fact parses as stored, so a bad field never leaves half an UPDATE. */
function commitV1(
  db: Firestore,
  tx: Transaction,
  uid: string,
  writes: readonly StoredWrite[],
  done: ProposeResult
): ProposeResult {
  if (writes.some((w) => w.parse(w.id, w.data) === null)) return { ok: false, reason: 'invalid' };
  for (const w of writes) tx.set(factDoc(db, uid, w.id), w.data);
  return done;
}

/** Writes only if every claim parses as stored (toClaim), guaranteeing atomic schema validity. */
function commitV2(
  db: Firestore,
  tx: Transaction,
  uid: string,
  claims: readonly OntologyClaim[],
  done: ProposeResult
): ProposeResult {
  if (claims.some((c) => toClaim(c.id, storedV2(c)) === null)) {
    return { ok: false, reason: 'invalid' };
  }
  for (const c of claims) tx.set(factDoc(db, uid, c.id), storedV2(c));
  return done;
}

/** "person:aunt-mary" → "aunt mary", so forgetting a person refuses facts about them. */
const subjectName = (subjectId: string): string =>
  subjectId.replace(/^\w+:/, '').replace(/[-_]/g, ' ');
const startsAfter = (f: { validFrom: string | null }, iso: string): boolean =>
  f.validFrom !== null && ms(f.validFrom) > ms(iso);

/**
 * FACTS_V1_READS_V2: v2 claims the v1 path read as v1, by id, so commitV1 writes any it
 * changes back as v2. Absent (flag off): v2 claims are skipped as unreadable, as before.
 */
type V2Seen = Map<string, OntologyClaim>;

/** The v1 fact a v2 claim carries, checked by the strict v1 parser; null if it carries none. */
function v1View(c: OntologyClaim): FactV1 | null {
  // prettier-ignore
  const { v: _v, id, provenanceSpan: _ps, corroborations: _co, belief: _b, epistemicState: _es,
    agmLastOp: _op, scope: _sc, supersedesIds: _si, contradictsIds: _ci, derivedFromIds: _di,
    confirmationState: _cs, retractedByUser: _r, sourceRefs: _sr, ...v1 } = c;
  return toFactV1(id, { ...v1, v: FACT_VERSION_V1 });
}

/** No longer true by its v2 state alone: v1 has no field for that, so v1 must not see it. */
const v2Ended = (c: OntologyClaim): boolean =>
  c.validTo === null &&
  c.retiredAt === null &&
  (c.epistemicState === 'quarantined' ||
    c.epistemicState === 'retracted' ||
    c.epistemicState === 'superseded');

/** A native v2 claim stored at this id, else null (v1 docs and bad shapes). */
function storedClaim(id: string, data: unknown): OntologyClaim | null {
  const c = toClaim(id, data);
  return c && (data as { v?: unknown }).v === FACT_VERSION ? c : null;
}

function parseV1Docs(
  uid: string,
  docs: ReadonlyArray<{ id: string; data: () => unknown }>,
  seen?: V2Seen
): FactV1[] {
  return docs.flatMap((d) => {
    const data = d.data();
    const f = toFactV1(d.id, data);
    if (f) return [f];
    const claim = seen ? storedClaim(d.id, data) : null;
    if (claim && v2Ended(claim)) return [];
    const view = claim ? v1View(claim) : null;
    if (claim && view) seen?.set(d.id, claim);
    if (!view) log.warn({ uid, factId: d.id }, 'Skipped an unreadable fact');
    return view ? [view] : [];
  });
}

/**
 * A v2 claim with the v1 path's change applied: the four fields v1 reconciliation moves
 * (lastConfirmedAt on a repeat; validTo, retiredAt, supersededBy when replaced or
 * trimmed), every v2 field kept (sourceRefs above all: forgetting a legacy fact finds
 * its claims by them). Retired now: superseded by REV, as reconcileV2 would mark it.
 */
function claimWithV1Change(c: OntologyClaim, f: FactV1): OntologyClaim {
  const retiredNow = c.retiredAt === null && f.retiredAt !== null;
  return {
    ...c,
    lastConfirmedAt: f.lastConfirmedAt,
    validTo: f.validTo,
    retiredAt: f.retiredAt,
    supersededBy: f.supersededBy,
    ...(retiredNow ? { epistemicState: 'superseded' as const, agmLastOp: 'REV' as const } : {}),
  };
}

/**
 * A late arrival: a current fact already says a newer validFrom. The new fact is stored
 * as history, ended at the next validFrom on file (current or retired, not forgotten);
 * a retired fact whose window held its validFrom now ends there. Null when not late.
 */
function lateInsertV1(
  facts: readonly FactV1[],
  current: readonly FactV1[],
  fact: FactV1,
  validFrom: string,
  now: string
): FactV1[] | null {
  if (!current.some((f) => startsAfter(f, validFrom))) return null;
  const known = facts.filter((f) => f.forgottenAt === null);
  const next = known
    .filter((f) => startsAfter(f, validFrom))
    .sort((a, b) => ms(a.validFrom ?? '') - ms(b.validFrom ?? ''))[0];
  const history = { ...fact, validTo: next.validFrom, retiredAt: now, supersededBy: next.id };
  const trimmed = known
    .filter((f) => !isCurrentV1(f) && f.validTo !== null && ms(f.validTo) > ms(validFrom))
    .filter((f) => f.validFrom === null || ms(f.validFrom) < ms(validFrom))
    .map((f) => ({ ...f, validTo: validFrom, supersededBy: fact.id }));
  return [history, ...trimmed];
}

async function reconcileV1(
  db: Firestore,
  tx: Transaction,
  uid: string,
  p: FactProposal,
  normalized: { readonly value: string } & FactDomainField,
  env: Env
): Promise<ProposeResult> {
  const { value, ...stamp } = normalized;
  const id = createHash('sha256')
    .update(`${p.source}\u0000${p.sourceKey}`)
    .digest('hex')
    .slice(0, 20);
  // In the write's own transaction, as erase-user-record.ts expects: an erased or erasing
  // person (record gone, or marked) gets nothing written back.
  const user = await tx.get(db.collection('bogle_users').doc(uid));
  if (isErasedOrErasing(user)) return { ok: false, reason: 'erased' };
  const own = await tx.get(factDoc(db, uid, id));
  const peers = await samePersonPeers(db, tx, uid, p, env);
  const seen: V2Seen | undefined = flagOn('FACTS_V1_READS_V2', env) ? new Map() : undefined;
  if (own.exists) {
    // This very source item was stored already; a v2 copy of it counts, ended or not.
    const ownClaim = seen ? storedClaim(own.id, own.data()) : null;
    const fact = ownClaim ? v1View(ownClaim) : parseV1Docs(uid, [own])[0];
    return fact
      ? { ok: true, op: 'noop', fact, duplicate: true }
      : { ok: false, reason: 'unreadable' };
  }
  const facts = parseV1Docs(uid, peers, seen);
  const key = valueKey(value);
  const now = (p.at ?? new Date()).toISOString();
  const current = facts.filter(isCurrentV1);
  const same = current.find((f) => valueKey(f.value) === key);
  if (same) {
    const fact = { ...same, lastConfirmedAt: laterOf(now, same.lastConfirmedAt) };
    return commitV1(db, tx, uid, v1Writes([fact], seen), {
      ok: true,
      op: 'noop',
      fact,
      duplicate: false,
    });
  }
  const validFrom = p.validFrom ?? null;
  const provenance = p.provenance === 'user_said' ? 'user_said' : 'inferred';
  // prettier-ignore
  const fact: FactV1 = {
    v: FACT_VERSION_V1, id, subjectId: p.subjectId, attribute: p.attribute, value, validFrom,
    validTo: null, learnedAt: now, retiredAt: null, supersededBy: null,
    sourceEpisodeId: p.sourceEpisodeId ?? null, source: p.source, provenance,
    confidence: p.confidence ?? 0.8,
    sensitive: p.sensitive ?? false, forgottenAt: null, lastConfirmedAt: now, ...stamp,
  };
  if (isSingleValued(p.attribute) && validFrom !== null) {
    const late = lateInsertV1(facts, current, fact, validFrom, now);
    const history = { ok: true, op: 'history', duplicate: false } as const;
    if (late) return commitV1(db, tx, uid, v1Writes(late, seen), { ...history, fact: late[0] });
  }
  const replaced = isSingleValued(p.attribute) ? current : [];
  const retired = replaced.map((old) => ({
    ...old,
    validTo: laterOf(validFrom ?? now, old.validFrom),
    retiredAt: now,
    supersededBy: id,
  }));
  const op = replaced.length > 0 ? 'update' : 'add';
  return commitV1(db, tx, uid, v1Writes([...retired, fact], seen), {
    ok: true,
    op,
    fact,
    duplicate: false,
  });
}

async function reconcileV2(
  db: Firestore,
  tx: Transaction,
  uid: string,
  p: FactProposal,
  value: string,
  span: ProvenanceSpan,
  gate: Exclude<DoubtMemDecision, { decision: 'reject' }>,
  now: string,
  stamp: FactDomainField,
  env: Env
): Promise<ProposeResult> {
  const user = await tx.get(db.collection('bogle_users').doc(uid));
  if (isErasedOrErasing(user)) return { ok: false, reason: 'erased' };

  if (p.action === 'retract') {
    const snap = await tx.get(factsQuery(db, uid));
    const allClaims = parseFacts(uid, snap.docs);
    const transition = computeAgmContract({
      subjectId: p.subjectId,
      attribute: p.attribute,
      value,
      targetClaimId: p.targetClaimId,
      now,
      allClaims,
    });
    if (!transition) return { ok: false, reason: 'not_found' };
    return commitV2(db, tx, uid, transition.writes, {
      ok: true,
      op: transition.op,
      agmOp: transition.agmOp,
      fact: transition.fact,
      duplicate: transition.duplicate,
      contractedIds: transition.contractedIds,
    });
  }

  const id = createHash('sha256')
    .update(`${p.source}\u0000${p.sourceKey}`)
    .digest('hex')
    .slice(0, 20);
  const own = await tx.get(factDoc(db, uid, id));
  const peerDocs = await samePersonPeers(db, tx, uid, p, env);
  if (own.exists) {
    const claim = parseFacts(uid, [own])[0];
    if (!claim) return { ok: false, reason: 'unreadable' };
    const { writes, fact } = computeOwnRepeat(claim, value, span, gate);
    return commitV2(db, tx, uid, writes, { ok: true, op: 'noop', agmOp: 'DUP', fact, duplicate: true }); // prettier-ignore
  }
  const peers = parseFacts(uid, peerDocs);
  const transition = computeAgmAssert({
    id,
    subjectId: p.subjectId,
    attribute: p.attribute,
    value,
    validFrom: p.validFrom ?? null,
    validTo: p.validTo ?? null,
    source: p.source,
    sourceEpisodeId: p.sourceEpisodeId ?? null,
    confidence: p.confidence,
    sensitive: p.sensitive ?? false,
    scope: p.scope ?? [],
    derivedFromIds: p.derivedFromIds ?? [],
    sourceRefs: p.sourceRefs ?? [],
    span,
    gate,
    now,
    peers,
    ...stamp,
  });
  return commitV2(db, tx, uid, transition.writes, {
    ok: true,
    op: transition.op,
    agmOp: transition.agmOp,
    fact: transition.fact,
    duplicate: transition.duplicate,
  });
}

/** Ferni (isPersonaSubject drops him whatever the relation), or a teammate with no relation
 * to the person stated, here or on file. */
async function personaSubject(db: Firestore, uid: string, p: FactProposal, value: string) {
  const name = subjectName(p.subjectId);
  const stated = p.relationship ?? (p.attribute === 'relation' ? value : null);
  if (!isPersonaSubject(name, stated)) return false;
  const ids = samePersonKeys(p.subjectId);
  const reads = ids.map((id) => getCurrentFacts(db, uid, id, 'relation', { MEMORY_FACTS: 'on' }));
  const onFile = (await Promise.all(reads)).flat();
  return onFile.every((f) => isPersonaSubject(name, f.value));
}

function validateV2Extras(p: FactProposal): boolean {
  if (
    p.scope !== undefined &&
    (!Array.isArray(p.scope) || p.scope.length > 16 || !p.scope.every(isValidScopeTag))
  ) {
    return false;
  }
  if (
    p.derivedFromIds !== undefined &&
    (!Array.isArray(p.derivedFromIds) ||
      p.derivedFromIds.length > 64 ||
      !p.derivedFromIds.every(isFactId))
  ) {
    return false;
  }
  if (p.confirmationState !== undefined && !isValidConfirmationState(p.confirmationState)) {
    return false;
  }
  if (p.targetClaimId !== undefined && !isFactId(p.targetClaimId)) {
    return false;
  }
  if (
    p.sourceRefs !== undefined &&
    (!Array.isArray(p.sourceRefs) || p.sourceRefs.length > 32 || !p.sourceRefs.every(isSourceRef))
  ) {
    return false;
  }
  if (
    p.validTo !== undefined &&
    p.validTo !== null &&
    (typeof p.validTo !== 'string' ||
      !p.validTo.includes('T') ||
      Number.isNaN(Date.parse(p.validTo)))
  ) {
    return false;
  }
  return true;
}

/** ADD, UPDATE or NOOP (or AGM EXP/REV/DUP/CON when ONTOLOGY_CLAIM_V2 is on). */
export async function proposeFact(
  db: Firestore,
  uid: string,
  p: FactProposal,
  env: Env = process.env
): Promise<ProposeResult> {
  if (!memoryFactsEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!memberFacts(uid)) return { ok: false, reason: 'not_member' };
  const v2 = flagOn('ONTOLOGY_CLAIM_V2', env);
  if (!v2 && !isV1Attribute(p.attribute)) return { ok: false, reason: 'invalid' };
  const value = normalizeValue(p.attribute, p.value);
  if (
    !value ||
    !isFactId(p.sourceKey) ||
    !(p.at === undefined || (p.at instanceof Date && !Number.isNaN(p.at.getTime())))
  ) {
    return { ok: false, reason: 'invalid' };
  }
  const stamp = factDomainField(p.attribute, value, env);

  if (!v2) {
    if (p.provenance === 'persona_canon' || (await personaSubject(db, uid, p, value))) {
      recordFactRefused('persona', p.source);
      log.info({ uid, source: p.source, outcome: 'persona' }, 'Proposed');
      return { ok: false, reason: 'persona' };
    }
    // Fail closed: unreadable forgotten topics write nothing, as the readers return nothing.
    const { topics } = await firestoreForgottenStore(db).readForgotten(uid);
    if (!topics) return { ok: false, reason: 'unreadable' };
    if (
      isForgotten(
        factText({ entityName: subjectName(p.subjectId), attribute: p.attribute, value }),
        topics
      )
    ) {
      log.info({ uid, source: p.source, outcome: 'forgotten' }, 'Proposed');
      return { ok: false, reason: 'forgotten' };
    }
    const result = await db.runTransaction((tx) =>
      reconcileV1(db, tx, uid, p, { value, ...stamp }, env)
    );
    if (!result.ok && result.reason === 'erased') recordFactRefused('erased', p.source);
    log.info({ uid, source: p.source, outcome: result.ok ? result.op : result.reason }, 'Proposed');
    return result;
  }

  if (!validateV2Extras(p)) return { ok: false, reason: 'invalid' };
  const nowIso = (p.at ?? new Date()).toISOString();
  const span = resolveProposalSpan({
    provenanceSpan: p.provenanceSpan,
    provenance: p.provenance,
    source: p.source,
    sourceEpisodeId: p.sourceEpisodeId,
    nowIso,
  });
  if (!span) return { ok: false, reason: 'invalid' };

  const gate = evaluateWriteFaithfulness({
    attribute: p.attribute,
    value,
    legacyProvenance: p.provenance,
    span,
    scope: p.scope ?? [],
    confirmationState: p.confirmationState ?? 'not_required',
    nowIso,
    action: p.action ?? 'assert',
    errandExpiresAt: p.errandExpiresAt,
  });
  if (gate.decision === 'reject') {
    if (gate.reason === 'persona') recordFactRefused('persona', p.source);
    log.info({ uid, source: p.source, outcome: gate.reason }, 'Proposed');
    return { ok: false, reason: gate.reason };
  }
  if (await personaSubject(db, uid, p, value)) {
    recordFactRefused('persona', p.source);
    log.info({ uid, source: p.source, outcome: 'persona' }, 'Proposed');
    return { ok: false, reason: 'persona' };
  }

  const { topics } = await firestoreForgottenStore(db).readForgotten(uid);
  if (!topics) return { ok: false, reason: 'unreadable' };
  if (
    isForgotten(
      factText({ entityName: subjectName(p.subjectId), attribute: p.attribute, value }),
      topics
    )
  ) {
    log.info({ uid, source: p.source, outcome: 'forgotten' }, 'Proposed');
    return { ok: false, reason: 'forgotten' };
  }

  const result = await db.runTransaction((tx) =>
    reconcileV2(db, tx, uid, p, value, span, gate, nowIso, stamp, env)
  );
  if (!result.ok && result.reason === 'erased') recordFactRefused('erased', p.source);
  log.info({ uid, source: p.source, outcome: result.ok ? result.op : result.reason }, 'Proposed');
  return result;
}
