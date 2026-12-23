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

/** Writes only if every fact parses as stored (toFactV1), so a bad field never leaves half an UPDATE. */
function commitV1(
  db: Firestore,
  tx: Transaction,
  uid: string,
  facts: readonly FactV1[],
  done: ProposeResult
): ProposeResult {
  if (facts.some((f) => toFactV1(f.id, storedV1(f)) === null)) {
    return { ok: false, reason: 'invalid' };
  }
  for (const f of facts) tx.set(factDoc(db, uid, f.id), storedV1(f));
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

function parseV1Docs(
  uid: string,
  docs: ReadonlyArray<{ id: string; data: () => unknown }>
): FactV1[] {
  return docs.flatMap((d) => {
    const f = toFactV1(d.id, d.data());
    if (!f) log.warn({ uid, factId: d.id }, 'Skipped an unreadable fact');
    return f ? [f] : [];
  });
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
  normalized: { readonly value: string } & FactDomainField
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
  const peers = await tx.get(factsQuery(db, uid, p.subjectId, p.attribute));
  if (own.exists) {
    const fact = parseV1Docs(uid, [own])[0];
    return fact
      ? { ok: true, op: 'noop', fact, duplicate: true }
      : { ok: false, reason: 'unreadable' };
  }
  const facts = parseV1Docs(uid, peers.docs);
  const key = valueKey(value);
  const now = (p.at ?? new Date()).toISOString();
  const current = facts.filter(isCurrentV1);
  const same = current.find((f) => valueKey(f.value) === key);
  if (same) {
    const fact = { ...same, lastConfirmedAt: laterOf(now, same.lastConfirmedAt) };
    return commitV1(db, tx, uid, [fact], { ok: true, op: 'noop', fact, duplicate: false });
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
    if (late) return commitV1(db, tx, uid, late, { ...history, fact: late[0] });
  }
  const replaced = isSingleValued(p.attribute) ? current : [];
  const retired = replaced.map((old) => ({
    ...old,
    validTo: laterOf(validFrom ?? now, old.validFrom),
    retiredAt: now,
    supersededBy: id,
  }));
  const op = replaced.length > 0 ? 'update' : 'add';
  return commitV1(db, tx, uid, [...retired, fact], { ok: true, op, fact, duplicate: false });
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
  stamp: FactDomainField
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
  const peerSnap = await tx.get(factsQuery(db, uid, p.subjectId, p.attribute));
  if (own.exists) {
    const claim = parseFacts(uid, [own])[0];
    if (!claim) return { ok: false, reason: 'unreadable' };
    const { writes, fact } = computeOwnRepeat(claim, value, span, gate);
    return commitV2(db, tx, uid, writes, { ok: true, op: 'noop', agmOp: 'DUP', fact, duplicate: true }); // prettier-ignore
  }
  const peers = parseFacts(uid, peerSnap.docs);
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
  // The two extractors name one person differently (person:alex, entity:alex): read both.
  const slug = p.subjectId.replace(/^\w+:/, '');
  const ids = [...new Set([p.subjectId, `person:${slug}`, `entity:${slug}`])];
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
      reconcileV1(db, tx, uid, p, { value, ...stamp })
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
    reconcileV2(db, tx, uid, p, value, span, gate, nowIso, stamp)
  );
  if (!result.ok && result.reason === 'erased') recordFactRefused('erased', p.source);
  log.info({ uid, source: p.source, outcome: result.ok ? result.op : result.reason }, 'Proposed');
  return result;
}
