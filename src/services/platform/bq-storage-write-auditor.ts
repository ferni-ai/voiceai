/**
 * BigQuery Storage Write API & Telemetry Schema-Cap Auditor
 *
 * Pure deterministic telemetry-pipeline verifier auditing BigQuery write
 * batches against SOTA Storage Write API invariants:
 * - Zero legacy streaming `insertAll` usage
 * - Bounded repeated-field cardinality (catches >200 active-flag `call_events` cap blowups)
 * - Idempotent committed stream offsets for exactly-once delivery
 * - Dead-letter ratio and batch payload ceiling enforcement
 *
 * @module services/platform/bq-storage-write-auditor
 */

export type BqWriteMode = 'storage_write_committed' | 'storage_write_default' | 'legacy_insert_all';

export interface BqWriteBatchSample {
  batchId: string;
  tableName: string;
  writeMode: BqWriteMode;
  rowCount: number;
  payloadBytes: number;
  maxRepeatedFieldItems: number;
  hasIdempotentOffset: boolean;
  deadLetterRows: number;
}

export interface BqStorageWriteAuditInput {
  batches: BqWriteBatchSample[];
  maxRepeatedItemsCap?: number;
  maxBatchBytes?: number;
  maxDeadLetterRate?: number;
}

interface BqAuditFinding {
  batchId: string;
  tableName: string;
  code:
    | 'LEGACY_INSERT_ALL'
    | 'REPEATED_FIELD_CAP_BREACH'
    | 'MISSING_IDEMPOTENT_OFFSET'
    | 'BATCH_PAYLOAD_OVERSIZED'
    | 'DEAD_LETTER_RATE_HIGH';
  severity: 'error' | 'warning';
  detail: string;
}

interface BqStorageWriteAuditReport {
  status: 'compliant' | 'warnings_only' | 'non_compliant' | 'empty';
  totalBatches: number;
  totalRows: number;
  totalDeadLetterRows: number;
  deadLetterRate: number;
  storageWriteAdoptionRate: number;
  legacyBatchCount: number;
  capBreachCount: number;
  findings: BqAuditFinding[];
}

const DEFAULT_REPEATED_CAP = 200;
const DEFAULT_MAX_BATCH_BYTES = 9 * 1024 * 1024; // 9 MiB safe ceiling under 10 MiB gRPC frame cap
const DEFAULT_MAX_DLQ_RATE = 0.01;

const round4 = (v: number): number => Math.round(v * 10000) / 10000;

function auditSingleBatch(
  batch: BqWriteBatchSample,
  caps: { repeatedCap: number; maxBytes: number; maxDlqRate: number },
  findings: BqAuditFinding[]
): void {
  if (batch.writeMode === 'legacy_insert_all') {
    findings.push({
      batchId: batch.batchId,
      tableName: batch.tableName,
      code: 'LEGACY_INSERT_ALL',
      severity: 'error',
      detail: `Table ${batch.tableName} still uses legacy insertAll instead of Storage Write API`,
    });
  }

  if (batch.maxRepeatedFieldItems > caps.repeatedCap) {
    findings.push({
      batchId: batch.batchId,
      tableName: batch.tableName,
      code: 'REPEATED_FIELD_CAP_BREACH',
      severity: 'error',
      detail: `Repeated field count ${batch.maxRepeatedFieldItems} exceeds cap ${caps.repeatedCap}`,
    });
  }

  if (batch.writeMode === 'storage_write_committed' && !batch.hasIdempotentOffset) {
    findings.push({
      batchId: batch.batchId,
      tableName: batch.tableName,
      code: 'MISSING_IDEMPOTENT_OFFSET',
      severity: 'warning',
      detail: 'Committed Storage Write stream missing monotonic offset for exactly-once retries',
    });
  }

  if (batch.payloadBytes > caps.maxBytes) {
    findings.push({
      batchId: batch.batchId,
      tableName: batch.tableName,
      code: 'BATCH_PAYLOAD_OVERSIZED',
      severity: 'error',
      detail: `Batch payload ${batch.payloadBytes}B exceeds safe ${caps.maxBytes}B gRPC frame cap`,
    });
  }

  const rowDenom = Math.max(1, batch.rowCount);
  const dlqRate = batch.deadLetterRows / rowDenom;
  if (dlqRate > caps.maxDlqRate) {
    findings.push({
      batchId: batch.batchId,
      tableName: batch.tableName,
      code: 'DEAD_LETTER_RATE_HIGH',
      severity: 'error',
      detail: `Dead-letter rate ${(dlqRate * 100).toFixed(2)}% exceeds ceiling ${(caps.maxDlqRate * 100).toFixed(2)}%`,
    });
  }
}

export function auditBqStorageWriteBatches(
  input: BqStorageWriteAuditInput
): BqStorageWriteAuditReport {
  if (input.batches.length === 0) {
    return {
      status: 'empty',
      totalBatches: 0,
      totalRows: 0,
      totalDeadLetterRows: 0,
      deadLetterRate: 0,
      storageWriteAdoptionRate: 1,
      legacyBatchCount: 0,
      capBreachCount: 0,
      findings: [],
    };
  }

  const caps = {
    repeatedCap: input.maxRepeatedItemsCap ?? DEFAULT_REPEATED_CAP,
    maxBytes: input.maxBatchBytes ?? DEFAULT_MAX_BATCH_BYTES,
    maxDlqRate: input.maxDeadLetterRate ?? DEFAULT_MAX_DLQ_RATE,
  };

  const findings: BqAuditFinding[] = [];
  let totalRows = 0;
  let totalDeadLetterRows = 0;
  let legacyBatchCount = 0;
  let capBreachCount = 0;

  for (const batch of input.batches) {
    totalRows += Math.max(0, batch.rowCount);
    totalDeadLetterRows += Math.max(0, batch.deadLetterRows);
    if (batch.writeMode === 'legacy_insert_all') legacyBatchCount += 1;
    if (batch.maxRepeatedFieldItems > caps.repeatedCap) capBreachCount += 1;
    auditSingleBatch(batch, caps, findings);
  }

  const storageWriteAdoptionRate = round4(
    (input.batches.length - legacyBatchCount) / input.batches.length
  );
  const deadLetterRate = totalRows > 0 ? round4(totalDeadLetterRows / totalRows) : 0;
  const hasErrors = findings.some((f) => f.severity === 'error');
  const status = hasErrors ? 'non_compliant' : findings.length > 0 ? 'warnings_only' : 'compliant';

  return {
    status,
    totalBatches: input.batches.length,
    totalRows,
    totalDeadLetterRows,
    deadLetterRate,
    storageWriteAdoptionRate,
    legacyBatchCount,
    capBreachCount,
    findings,
  };
}
