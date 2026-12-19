/**
 * Bi-Temporal Memory Contradiction & Supersession Resolver.
 *
 * Pure, deterministic bi-temporal belief ledger enforcing explicit valid-time
 * (`validFrom`/`validTo`) and transaction-time (`recordedAt`) coordinates,
 * automatic contradiction supersession with provenance chains, and point-in-time
 * truth projections.
 */

export interface BiTemporalClaim {
  readonly claimId: string;
  readonly subjectId: string;
  readonly predicate: string;
  readonly value: string;
  readonly validFromMs: number;
  readonly validToMs: number | null;
  readonly recordedAtMs: number;
  readonly confidence: number;
  readonly sourceId: string;
}

interface ResolvedBeliefRecord {
  readonly claimId: string;
  readonly subjectId: string;
  readonly predicate: string;
  readonly value: string;
  readonly validFromMs: number;
  readonly validToMs: number | null;
  readonly recordedAtMs: number;
  readonly confidence: number;
  readonly sourceId: string;
  readonly status: 'active' | 'superseded' | 'expired';
  readonly supersededBy: string | null;
}

interface ContradictionSupersessionEvent {
  readonly key: string;
  readonly supersededClaimId: string;
  readonly supersedingClaimId: string;
  readonly previousValue: string;
  readonly nextValue: string;
  readonly effectiveValidFromMs: number;
}

export interface BiTemporalQueryOptions {
  readonly asOfValidMs: number;
  readonly asOfTxMs: number;
}

export interface BiTemporalResolutionReport {
  readonly asOfValidMs: number;
  readonly asOfTxMs: number;
  readonly ledger: readonly ResolvedBeliefRecord[];
  readonly activeTruths: readonly ResolvedBeliefRecord[];
  readonly supersessions: readonly ContradictionSupersessionEvent[];
  readonly contradictionCount: number;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function intervalsOverlap(
  aStart: number,
  aEnd: number | null,
  bStart: number,
  bEnd: number | null
): boolean {
  const endA = aEnd ?? Number.POSITIVE_INFINITY;
  const endB = bEnd ?? Number.POSITIVE_INFINITY;
  return aStart < endB && bStart < endA;
}

function isValidAt(record: ResolvedBeliefRecord, asOfValidMs: number): boolean {
  if (record.validFromMs > asOfValidMs) return false;
  if (record.validToMs !== null && record.validToMs <= asOfValidMs) return false;
  return true;
}

function compareClaimPrecedence(a: BiTemporalClaim, b: BiTemporalClaim): number {
  if (a.recordedAtMs !== b.recordedAtMs) return a.recordedAtMs - b.recordedAtMs;
  if (a.validFromMs !== b.validFromMs) return a.validFromMs - b.validFromMs;
  if (a.confidence !== b.confidence) return a.confidence - b.confidence;
  return a.claimId.localeCompare(b.claimId);
}

interface MutableRecord {
  readonly claimId: string;
  readonly subjectId: string;
  readonly predicate: string;
  readonly value: string;
  readonly validFromMs: number;
  validToMs: number | null;
  readonly recordedAtMs: number;
  readonly confidence: number;
  readonly sourceId: string;
  status: 'active' | 'superseded' | 'expired';
  supersededBy: string | null;
}

function resolveGroupClaims(
  key: string,
  claims: readonly BiTemporalClaim[],
  asOfValidMs: number
): { records: ResolvedBeliefRecord[]; supersessions: ContradictionSupersessionEvent[] } {
  const ordered = [...claims].sort(compareClaimPrecedence);
  const records: MutableRecord[] = [];
  const supersessions: ContradictionSupersessionEvent[] = [];

  for (const incoming of ordered) {
    const incomingVal = normalizeText(incoming.value);
    for (const prior of records) {
      if (prior.status !== 'active') continue;
      if (normalizeText(prior.value) === incomingVal) continue;
      if (
        !intervalsOverlap(
          prior.validFromMs,
          prior.validToMs,
          incoming.validFromMs,
          incoming.validToMs
        )
      ) {
        continue;
      }
      prior.status = 'superseded';
      prior.supersededBy = incoming.claimId;
      prior.validToMs =
        prior.validToMs === null
          ? incoming.validFromMs
          : Math.min(prior.validToMs, incoming.validFromMs);
      supersessions.push({
        key,
        supersededClaimId: prior.claimId,
        supersedingClaimId: incoming.claimId,
        previousValue: prior.value,
        nextValue: incoming.value,
        effectiveValidFromMs: incoming.validFromMs,
      });
    }

    const isExpired = incoming.validToMs !== null && incoming.validToMs <= asOfValidMs;
    records.push({
      claimId: incoming.claimId,
      subjectId: incoming.subjectId,
      predicate: incoming.predicate,
      value: incoming.value,
      validFromMs: incoming.validFromMs,
      validToMs: incoming.validToMs,
      recordedAtMs: incoming.recordedAtMs,
      confidence: Math.max(0, Math.min(1, incoming.confidence)),
      sourceId: incoming.sourceId,
      status: isExpired ? 'expired' : 'active',
      supersededBy: null,
    });
  }

  return { records, supersessions };
}

/**
 * Resolves a set of bi-temporal claims as of `(asOfValidMs, asOfTxMs)`:
 * ignores claims recorded after `asOfTxMs`, reconciles temporal contradictions
 * per `(subjectId, predicate)`, and returns the full provenance ledger plus
 * active truths at `asOfValidMs`.
 */
export function resolveBiTemporalBeliefs(
  claims: readonly BiTemporalClaim[],
  options: BiTemporalQueryOptions
): BiTemporalResolutionReport {
  const visible = claims.filter((c) => c.recordedAtMs <= options.asOfTxMs);
  const groups = new Map<string, BiTemporalClaim[]>();

  for (const claim of visible) {
    const key = `${normalizeText(claim.subjectId)}::${normalizeText(claim.predicate)}`;
    const bucket = groups.get(key) ?? [];
    bucket.push(claim);
    groups.set(key, bucket);
  }

  const ledger: ResolvedBeliefRecord[] = [];
  const supersessions: ContradictionSupersessionEvent[] = [];

  for (const [key, groupClaims] of groups.entries()) {
    const resolved = resolveGroupClaims(key, groupClaims, options.asOfValidMs);
    ledger.push(...resolved.records);
    supersessions.push(...resolved.supersessions);
  }

  const activeTruths = ledger.filter(
    (record) => record.status === 'active' && isValidAt(record, options.asOfValidMs)
  );

  return {
    asOfValidMs: options.asOfValidMs,
    asOfTxMs: options.asOfTxMs,
    ledger,
    activeTruths,
    supersessions,
    contradictionCount: supersessions.length,
  };
}
