/**
 * Zero-PII `DreamRunRecord` construction and idempotent transactional persistence helpers.
 *
 * Pure orchestration helper: zero Firestore or vendor SDK imports.
 *
 * @module intelligence/dreaming/dream-record-ops
 */

import {
  DREAM_SCHEMA_VERSION,
  toDreamRunRecord,
  type DreamCadence,
  type DreamRunCounts,
  type DreamRunRecord,
  type DreamSkipReason,
} from './domain/dream-types.js';
import type { DreamRunsStore } from './ports/dream-ports.js';

export interface DreamRecordBuildArgs {
  readonly runId: string;
  readonly userId: string;
  readonly cadence: DreamCadence;
  readonly periodKey: string;
  readonly status: 'completed' | 'skipped' | 'failed';
  readonly skipReason: DreamSkipReason | null;
  readonly errorName: string | null;
  readonly startedAt: Date;
  readonly completedAt: Date;
  readonly counts: DreamRunCounts;
}

export function buildDreamRunRecord(p: DreamRecordBuildArgs): DreamRunRecord {
  const durationMs = Math.max(0, Math.round(p.completedAt.getTime() - p.startedAt.getTime()));
  const record = toDreamRunRecord(p.runId, {
    v: DREAM_SCHEMA_VERSION,
    userId: p.userId,
    cadence: p.cadence,
    periodKey: p.periodKey,
    status: p.status,
    skipReason: p.skipReason,
    errorName: p.errorName,
    startedAt: p.startedAt.toISOString(),
    completedAt: p.completedAt.toISOString(),
    durationMs,
    counts: p.counts,
  });
  if (!record) {
    throw new Error('dream-runner: constructed invalid DreamRunRecord');
  }
  return record;
}

/**
 * Transactionally persists a `DreamRunRecord`, refusing to write if the account is erased
 * or if an already-completed run exists for the same idempotent `runId`.
 */
export async function persistDreamRunRecord(
  runsStore: DreamRunsStore,
  record: DreamRunRecord
): Promise<{ readonly saved: boolean; readonly existingCompleted: DreamRunRecord | null }> {
  return runsStore.runTransaction(async (tx) => {
    if (await tx.isAccountErased(record.userId)) {
      return { saved: false, existingCompleted: null };
    }
    const existing = await tx.getById(record.userId, record.runId);
    if (existing !== null && existing.status === 'completed') {
      return { saved: false, existingCompleted: existing };
    }
    tx.save(record.userId, record);
    return { saved: true, existingCompleted: null };
  });
}
