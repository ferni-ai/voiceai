/**
 * L1 Firestore reader for canonical MEMORY_VIEW: reads OntologyClaim v2 docs
 * from bogle_users/{uid}/facts and typed prediction items from
 * bogle_users/{uid}/ontology_predictions. Never logs PII.
 *
 * @module memory/storage/canonical-memory-view-reader
 */

import type { Firestore } from '@google-cloud/firestore';
import { createLogger } from '../../utils/safe-logger.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { toClaim } from '../facts/fact.js';
import type {
  CanonicalClaimRecord,
  CanonicalPredictionRecord,
} from '../../intelligence/memory-view/canonical.js';

const log = createLogger({ module: 'CanonicalMemoryViewReader' });

const MAX_CLAIMS = 500;
const MAX_PREDICTIONS = 100;
const PREDICTION_KINDS = new Set(['anticipation', 'risk', 'opportunity', 'prediction']);
const PREDICTION_STATUSES = new Set([
  'active',
  'surfaced_in_call',
  'confirmed',
  'dismissed_by_user',
  'expired',
]);

function parsePrediction(
  id: string,
  raw: Record<string, unknown>
): CanonicalPredictionRecord | null {
  const kind = typeof raw.kind === 'string' && PREDICTION_KINDS.has(raw.kind) ? raw.kind : null;
  const status =
    typeof raw.status === 'string' && PREDICTION_STATUSES.has(raw.status) ? raw.status : null;
  const summary = typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.trim() : null;
  const horizon = typeof raw.horizon === 'string' ? raw.horizon : 'medium_term';
  const probability =
    typeof raw.probability === 'number' && Number.isFinite(raw.probability)
      ? Math.max(0, Math.min(1, raw.probability))
      : 0.5;
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString();
  const forgottenAt = typeof raw.forgottenAt === 'string' ? raw.forgottenAt : null;
  if (!kind || !status || !summary) return null;
  const ew = raw.evaluationWindow as { startAt?: unknown; endAt?: unknown } | undefined;
  const evaluationWindow =
    ew && typeof ew.startAt === 'string' && typeof ew.endAt === 'string'
      ? { startAt: ew.startAt, endAt: ew.endAt }
      : undefined;
  return {
    id,
    kind: kind as CanonicalPredictionRecord['kind'],
    horizon,
    summary,
    probability,
    status: status as CanonicalPredictionRecord['status'],
    ...(evaluationWindow && { evaluationWindow }),
    createdAt,
    forgottenAt,
  };
}

export function createCanonicalMemoryViewReader(getDb: () => Firestore | null = getFirestoreDb): {
  canonicalClaims: (userId: string) => Promise<CanonicalClaimRecord[]>;
  canonicalPredictions: (userId: string) => Promise<CanonicalPredictionRecord[]>;
} {
  return {
    async canonicalClaims(userId) {
      const db = getDb();
      if (!db) return [];
      const snap = await db
        .collection('bogle_users')
        .doc(userId)
        .collection('facts')
        .limit(MAX_CLAIMS)
        .get();
      const claims: CanonicalClaimRecord[] = [];
      for (const doc of snap.docs) {
        const parsed = toClaim(doc.id, doc.data());
        if (parsed) claims.push(parsed);
      }
      log.info({ claimCount: claims.length }, 'Loaded canonical claims for memory view');
      return claims;
    },
    async canonicalPredictions(userId) {
      const db = getDb();
      if (!db) return [];
      const snap = await db
        .collection('bogle_users')
        .doc(userId)
        .collection('ontology_predictions')
        .limit(MAX_PREDICTIONS)
        .get();
      const out: CanonicalPredictionRecord[] = [];
      for (const doc of snap.docs) {
        const parsed = parsePrediction(doc.id, doc.data());
        if (parsed) out.push(parsed);
      }
      return out;
    },
  };
}
