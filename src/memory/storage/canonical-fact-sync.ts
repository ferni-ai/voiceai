/**
 * Wave-2 canonical fact (bogle_users/{uid}/facts) matching, forget, and
 * supersede write helpers used by memory-control-store.ts.
 *
 * @module memory/storage/canonical-fact-sync
 */
import { initialBelief } from '../domain/belief.js';
import { buildProvenanceSpan } from '../domain/provenance.js';
import {
  FACT_VERSION,
  normalizeValue,
  toClaim,
  type FactAttribute,
  type OntologyClaim,
} from '../facts/fact.js';
import {
  CANONICAL_SCAN_LIMIT,
  normalizeSubjectKey,
  OTHER_KV,
  splitCanonicalAttributeValue,
} from './canonical-fact-read.js';

const norm = (v: unknown): string =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

interface TargetFactMatch {
  id: string;
  subjectKey: string;
  valueKey: string;
}

/** A stored fact to find the claims of; from dynamic_facts unless `collection` says otherwise. */
interface SourceFact {
  id: string;
  data: Record<string, unknown>;
  collection?: string;
}

function buildTargets(entries: readonly SourceFact[]): {
  idSet: Set<string>;
  sourceRefSet: Set<string>;
  targets: TargetFactMatch[];
} {
  const idSet = new Set<string>();
  const sourceRefSet = new Set<string>();
  const targets: TargetFactMatch[] = [];
  for (const e of entries) {
    idSet.add(e.id);
    sourceRefSet.add(`${e.collection ?? 'dynamic_facts'}:${e.id}`);
    const val = norm(e.data.value);
    if (val) {
      targets.push({
        id: e.id,
        subjectKey: normalizeSubjectKey(e.data.entityName ?? e.data.subjectId ?? e.data.subject),
        valueKey: val,
      });
    }
  }
  return { idSet, sourceRefSet, targets };
}

function canonicalMatchesTargets(
  docId: string,
  raw: Record<string, unknown>,
  matcher: { idSet: Set<string>; sourceRefSet: Set<string>; targets: TargetFactMatch[] }
): boolean {
  if (typeof raw.forgottenAt === 'string') return false;
  if (matcher.idSet.has(docId)) return true;
  if (
    Array.isArray(raw.sourceRefs) &&
    raw.sourceRefs.some((r) => typeof r === 'string' && matcher.sourceRefSet.has(r))
  ) {
    return true;
  }
  if (typeof raw.value !== 'string') return false;
  const docSubject = normalizeSubjectKey(raw.subjectId ?? raw.entityName);
  const rawVal = norm(raw.value);
  const split = splitCanonicalAttributeValue(String(raw.attribute ?? ''), raw.value);
  const splitVal = norm(split.value);
  return matcher.targets.some(
    (t) => t.subjectKey === docSubject && (t.valueKey === rawVal || t.valueKey === splitVal)
  );
}

/** Docs one subject/value scan reads at most; past it the match is partial. */
const CANONICAL_MATCH_SCAN_CAP = 5000;

/**
 * The copy scan stopped at CANONICAL_MATCH_SCAN_CAP, so copies further on may be missed.
 * Forget and correct throw it before writing anything: a capped match must never be
 * reported as forgotten or corrected while a copy may still be served.
 */
export class CanonicalScanIncompleteError extends Error {
  constructor(readonly matched: number) {
    super('Canonical fact scan stopped at its cap; copies past it may remain');
    this.name = 'CanonicalScanIncompleteError';
  }
}

export interface CanonicalMatch {
  matches: Array<{ id: string; data: Record<string, unknown> }>;
  /** False when the scan stopped at its cap, so copies further on may be missed. */
  complete: boolean;
}

/**
 * The live canonical docs for these facts: each entry's own id read directly (a caller
 * acting on a listed fact always has it), then every doc matching by source ref or by
 * subject and value, paged through the whole collection up to the scan cap.
 */
export async function findMatchingCanonicalDocsInCollection(
  col: FirebaseFirestore.CollectionReference | null,
  entries: readonly SourceFact[],
  scanCap: number = CANONICAL_MATCH_SCAN_CAP
): Promise<CanonicalMatch> {
  if (!col || entries.length === 0) return { matches: [], complete: true };
  const matcher = buildTargets(entries);
  const found = new Map<string, Record<string, unknown>>();
  const keep = (id: string, data: Record<string, unknown> | undefined): void => {
    if (data && canonicalMatchesTargets(id, data, matcher)) found.set(id, data);
  };
  const direct = await Promise.all([...matcher.idSet].map(async (id) => col.doc(id).get()));
  for (const d of direct) keep(d.id, d.exists ? d.data() : undefined);

  const result = (complete: boolean): CanonicalMatch => ({
    matches: [...found].map(([id, data]) => ({ id, data })),
    complete,
  });
  let scanned = 0;
  let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    const page: FirebaseFirestore.Query = last ? col.startAfter(last) : col;
    // eslint-disable-next-line no-await-in-loop -- each page starts after the previous one
    const snap = await page.limit(CANONICAL_SCAN_LIMIT).get();
    for (const d of snap.docs) keep(d.id, d.data());
    scanned += snap.docs.length;
    if (snap.docs.length < CANONICAL_SCAN_LIMIT) return result(true);
    if (scanned >= scanCap) return result(false);
    last = snap.docs[snap.docs.length - 1];
  }
}

export function canonicalForgetPatch(
  data: Record<string, unknown>,
  at: string
): Record<string, unknown> {
  if (data.v === FACT_VERSION) {
    return { forgottenAt: at, retractedByUser: true, epistemicState: 'retracted' };
  }
  return { forgottenAt: at };
}

export function canonicalSupersedePatch(
  data: Record<string, unknown>,
  replacedById: string,
  at: string
): Record<string, unknown> {
  if (data.v === FACT_VERSION) {
    return {
      forgottenAt: at,
      retiredAt: at,
      supersededBy: replacedById,
      epistemicState: 'superseded',
      retractedByUser: true,
    };
  }
  return { forgottenAt: at, retiredAt: at, supersededBy: replacedById };
}

export function buildReplacementCanonicalClaim(
  superseded: ReadonlyArray<{ id: string; data: Record<string, unknown> }>,
  right: { id: string; data: Record<string, unknown> },
  at: string
): Omit<OntologyClaim, 'id'> | null {
  const firstClaim = superseded.map((s) => toClaim(s.id, s.data)).find((c) => c !== null);
  if (!firstClaim) return null;
  const attribute: FactAttribute = firstClaim.attribute;
  const rightValue = String(right.data.value ?? '').trim();
  const rightKey = String(right.data.key ?? '').trim();
  const proposedRaw =
    attribute === 'other' && rightKey && OTHER_KV.test(firstClaim.value)
      ? `${rightKey.replace(/_/g, ' ')}: ${rightValue}`
      : rightValue;
  const normalized = normalizeValue(attribute, proposedRaw);
  if (!normalized) return null;
  const doc: Omit<OntologyClaim, 'id'> = {
    v: FACT_VERSION,
    subjectId: firstClaim.subjectId,
    attribute,
    value: normalized,
    validFrom: at,
    validTo: null,
    learnedAt: at,
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: null,
    source: 'manual',
    provenance: 'user_said',
    confidence: 1,
    sensitive: firstClaim.sensitive,
    forgottenAt: null,
    lastConfirmedAt: at,
    provenanceSpan: buildProvenanceSpan({
      speaker: 'caller',
      sourceKind: 'app_correction',
      utteredAt: at,
      kind: 'claim',
      quote: normalized,
    }),
    corroborations: [],
    belief: initialBelief({ kind: 'claim', speaker: 'caller', confidence: 1, confirmed: true }),
    epistemicState: 'asserted',
    agmLastOp: 'REV',
    scope: [...firstClaim.scope],
    supersedesIds: superseded.map((s) => s.id).slice(0, 64),
    contradictsIds: [],
    derivedFromIds: [],
    confirmationState: 'confirmed_by_caller',
    retractedByUser: false,
    sourceRefs: [`dynamic_facts:${right.id}`],
  };
  return toClaim(right.id, doc) ? doc : null;
}
