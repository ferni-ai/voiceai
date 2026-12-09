/**
 * Pure analytical planners for Deep Nightly Dream:
 * - Non-destructive contradiction detection & healing (`supersede` vs `flag_contested`)
 * - Cross-domain synthesis across work/health/people/money/dates/practice/general
 *
 * Pure domain module: zero Firestore, vendor SDK, or I/O imports.
 *
 * @module intelligence/dreaming/nightly-analysis
 */

import type { DreamDomain } from './domain/dream-types.js';
import type {
  ContradictionResolution,
  CrossDomainSynthesisLink,
  DreamClaimItem,
  DreamEpisodeItem,
} from './ports/dream-ports.js';

const SINGLE_VALUED_ATTRIBUTES: ReadonlySet<string> = new Set([
  'phone',
  'city',
  'employer',
  'role',
  'relation',
  'birthday',
  'relationship_status',
  'living_situation',
  'school',
]);

const HIGH_CONFIDENCE_MEAN = 0.8;
const HIGH_CONFIDENCE_MAX_VARIANCE = 0.04;
const CROSS_DOMAIN_WINDOW_MS = 72 * 60 * 60 * 1000;

const isHighConfidenceDirect = (c: DreamClaimItem): boolean =>
  c.speaker === 'caller' &&
  c.confidence >= HIGH_CONFIDENCE_MEAN &&
  c.variance <= HIGH_CONFIDENCE_MAX_VARIANCE;

function resolveConflictPair(
  older: DreamClaimItem,
  newer: DreamClaimItem
): ContradictionResolution {
  if (older.editedByUser) {
    return {
      action: 'flag_contested',
      winnerClaimId: null,
      supersededClaimId: null,
      claimIds: [older.id, newer.id],
      preserveHistory: true,
      reason: 'user_edited_protected',
    };
  }
  if (isHighConfidenceDirect(older) && isHighConfidenceDirect(newer)) {
    return {
      action: 'flag_contested',
      winnerClaimId: null,
      supersededClaimId: null,
      claimIds: [older.id, newer.id],
      preserveHistory: true,
      reason: 'high_confidence_conflict',
    };
  }
  if (newer.confidence >= older.confidence - 0.05) {
    return {
      action: 'supersede',
      winnerClaimId: newer.id,
      supersededClaimId: older.id,
      claimIds: [older.id, newer.id],
      preserveHistory: true,
      reason: 'newer_higher_confidence',
    };
  }
  return {
    action: 'flag_contested',
    winnerClaimId: null,
    supersededClaimId: null,
    claimIds: [older.id, newer.id],
    preserveHistory: true,
    reason: 'high_confidence_conflict',
  };
}

/** Detects and non-destructively heals single-valued and explicit contradictions. */
export function detectAndPlanContradictions(
  claims: readonly DreamClaimItem[]
): ContradictionResolution[] {
  const active = claims.filter(
    (c) =>
      c.forgottenAt === null &&
      c.epistemicState !== 'superseded' &&
      c.epistemicState !== 'retracted' &&
      c.epistemicState !== 'quarantined'
  );
  const byId = new Map(active.map((c) => [c.id, c]));
  const seenPairs = new Set<string>();
  const resolutions: ContradictionResolution[] = [];

  const recordPair = (a: DreamClaimItem, b: DreamClaimItem): void => {
    if (a.id === b.id) return;
    const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (seenPairs.has(pairKey)) return;
    seenPairs.add(pairKey);
    const [older, newer] = Date.parse(a.recordedAt) <= Date.parse(b.recordedAt) ? [a, b] : [b, a];
    resolutions.push(resolveConflictPair(older, newer));
  };

  const slotGroups = new Map<string, DreamClaimItem[]>();
  for (const claim of active) {
    if (!SINGLE_VALUED_ATTRIBUTES.has(claim.attribute)) continue;
    const key = `${claim.subjectId}|${claim.attribute}`;
    const list = slotGroups.get(key) ?? [];
    list.push(claim);
    slotGroups.set(key, list);
  }
  for (const group of slotGroups.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i - 1]!.normalizedValueHash !== sorted[i]!.normalizedValueHash) {
        recordPair(sorted[i - 1]!, sorted[i]!);
      }
    }
  }
  for (const claim of active) {
    for (const otherId of claim.contradictsIds) {
      const other = byId.get(otherId);
      if (other) recordPair(claim, other);
    }
  }
  return resolutions;
}

/** Synthesizes cross-domain links from episodes and claims sharing entities within 72h. */
export function synthesizeCrossDomainLinks(
  episodes: readonly DreamEpisodeItem[],
  claims: readonly DreamClaimItem[]
): CrossDomainSynthesisLink[] {
  const validEpisodes = episodes.filter((e) => e.forgottenAt === null);
  const validClaims = claims.filter((c) => c.forgottenAt === null);

  interface Bucket {
    readonly fromDomain: DreamDomain;
    readonly toDomain: DreamDomain;
    readonly sharedEntityIds: Set<string>;
    readonly episodeIds: Set<string>;
    readonly claimIds: Set<string>;
    coOccurrences: number;
  }

  const buckets = new Map<string, Bucket>();
  const getBucket = (d1: DreamDomain, d2: DreamDomain): Bucket => {
    const [fromDomain, toDomain] = d1 < d2 ? [d1, d2] : [d2, d1];
    const key = `${fromDomain}|${toDomain}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        fromDomain,
        toDomain,
        sharedEntityIds: new Set<string>(),
        episodeIds: new Set<string>(),
        claimIds: new Set<string>(),
        coOccurrences: 0,
      };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  for (let i = 0; i < validEpisodes.length; i++) {
    const epA = validEpisodes[i]!;
    const uniqueDomains = [...new Set(epA.domains)];
    for (let x = 0; x < uniqueDomains.length; x++) {
      for (let y = x + 1; y < uniqueDomains.length; y++) {
        const b = getBucket(uniqueDomains[x]!, uniqueDomains[y]!);
        for (const ent of epA.entityIds) b.sharedEntityIds.add(ent);
        b.episodeIds.add(epA.id);
        b.coOccurrences++;
      }
    }
    for (let j = i + 1; j < validEpisodes.length; j++) {
      const epB = validEpisodes[j]!;
      const deltaMs = Math.abs(Date.parse(epA.occurredAt) - Date.parse(epB.occurredAt));
      if (deltaMs > CROSS_DOMAIN_WINDOW_MS) continue;
      const shared = epA.entityIds.filter((id) => epB.entityIds.includes(id));
      if (shared.length === 0) continue;
      for (const dA of epA.domains) {
        for (const dB of epB.domains) {
          if (dA === dB) continue;
          const b = getBucket(dA, dB);
          for (const ent of shared) b.sharedEntityIds.add(ent);
          b.episodeIds.add(epA.id);
          b.episodeIds.add(epB.id);
          b.coOccurrences++;
        }
      }
    }
  }

  for (const bucket of buckets.values()) {
    for (const claim of validClaims) {
      if (claim.domain !== bucket.fromDomain && claim.domain !== bucket.toDomain) continue;
      if (
        bucket.sharedEntityIds.has(claim.subjectId) ||
        (claim.objectEntityId !== null && bucket.sharedEntityIds.has(claim.objectEntityId))
      ) {
        bucket.claimIds.add(claim.id);
      }
    }
  }

  return [...buckets.values()].map((b) => ({
    fromDomain: b.fromDomain,
    toDomain: b.toDomain,
    sharedEntityIds: [...b.sharedEntityIds].sort(),
    episodeIds: [...b.episodeIds].sort(),
    claimIds: [...b.claimIds].sort(),
    coOccurrenceCount: b.coOccurrences,
    hypothesisConfidence: Math.min(0.85, Math.round((0.4 + 0.1 * b.coOccurrences) * 100) / 100),
  }));
}
