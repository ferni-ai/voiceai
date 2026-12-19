/**
 * BigQuery Storage Write API Batching, Schema-Drift & Backpressure Planner.
 *
 * Replaces legacy `tabledata.insertAll` streaming assumptions with deterministic
 * committed-stream micro-batch planning: enforces the 10 MB per-request wire
 * limit, caps nested array cardinality (preventing `call_events` >200-item
 * rejections), validates required columns + schema drift, routes invalid rows
 * to a dead-letter queue, and quantifies Storage Write vs `insertAll` cost.
 *
 * @module services/platform/bq-storage-write-planner
 */

export interface BqRowCandidate {
  readonly rowId: string;
  readonly payloadBytes: number;
  readonly columns: readonly string[];
  readonly maxArrayLength: number;
}

export interface BqSchemaContract {
  readonly tableId: string;
  readonly requiredColumns: readonly string[];
  readonly allowedColumns: readonly string[];
  readonly maxArrayCardinality?: number;
}

interface BqWritePlannerInput {
  readonly schema: BqSchemaContract;
  readonly rows: readonly BqRowCandidate[];
  readonly maxBatchBytes?: number;
  readonly maxBatchRows?: number;
  readonly pendingQueueDepth?: number;
  readonly maxQueueDepth?: number;
}

interface BqPlannedBatch {
  readonly batchIndex: number;
  readonly rowIds: readonly string[];
  readonly rowCount: number;
  readonly totalBytes: number;
}

interface BqDeadLetterRow {
  readonly rowId: string;
  readonly reasons: readonly string[];
}

type BqBackpressureAction = 'accept' | 'throttle_batch' | 'shed_to_dlq';

interface BqStorageWritePlan {
  readonly tableId: string;
  readonly streamMode: 'committed_exactly_once';
  readonly batches: readonly BqPlannedBatch[];
  readonly deadLetterRows: readonly BqDeadLetterRow[];
  readonly driftColumns: readonly string[];
  readonly backpressureAction: BqBackpressureAction;
  readonly acceptedRows: number;
  readonly acceptedBytes: number;
  readonly estimatedLegacyInsertAllUsd: number;
  readonly estimatedStorageWriteUsd: number;
  readonly estimatedSavingsPct: number;
}

const DEFAULT_MAX_BATCH_BYTES = 9 * 1024 * 1024; // 9 MiB headroom under 10 MB gRPC cap
const DEFAULT_MAX_BATCH_ROWS = 500;
const DEFAULT_MAX_ARRAY_CARDINALITY = 200;
const DEFAULT_MAX_QUEUE_DEPTH = 10_000;
const LEGACY_INSERT_ALL_USD_PER_GB = 0.05;
const STORAGE_WRITE_USD_PER_GB = 0.025;
const BYTES_PER_GB = 1024 * 1024 * 1024;

function validateRow(
  row: BqRowCandidate,
  requiredSet: ReadonlySet<string>,
  allowedSet: ReadonlySet<string>,
  maxArrayCardinality: number,
  maxBatchBytes: number
): { reasons: string[]; unknownColumns: string[] } {
  const reasons: string[] = [];
  const unknownColumns: string[] = [];
  const rowCols = new Set(row.columns);

  if (row.payloadBytes <= 0 || row.payloadBytes > maxBatchBytes) {
    reasons.push(`payload_bytes_out_of_range:${row.payloadBytes}`);
  }
  if (row.maxArrayLength > maxArrayCardinality) {
    reasons.push(`array_cardinality_exceeded:${row.maxArrayLength}>${maxArrayCardinality}`);
  }
  for (const req of requiredSet) {
    if (!rowCols.has(req)) {
      reasons.push(`missing_required_column:${req}`);
    }
  }
  if (allowedSet.size > 0) {
    for (const col of row.columns) {
      if (!allowedSet.has(col)) {
        unknownColumns.push(col);
      }
    }
    if (unknownColumns.length > 0) {
      reasons.push(`schema_drift_columns:${unknownColumns.join(',')}`);
    }
  }
  return { reasons, unknownColumns };
}

function packRowsIntoBatches(
  validRows: readonly BqRowCandidate[],
  maxBatchBytes: number,
  maxBatchRows: number
): BqPlannedBatch[] {
  const batches: BqPlannedBatch[] = [];
  let currentIds: string[] = [];
  let currentBytes = 0;

  const flush = (): void => {
    if (currentIds.length === 0) return;
    batches.push({
      batchIndex: batches.length,
      rowIds: currentIds,
      rowCount: currentIds.length,
      totalBytes: currentBytes,
    });
    currentIds = [];
    currentBytes = 0;
  };

  for (const row of validRows) {
    const wouldOverflowBytes = currentBytes + row.payloadBytes > maxBatchBytes;
    const wouldOverflowRows = currentIds.length >= maxBatchRows;
    if (currentIds.length > 0 && (wouldOverflowBytes || wouldOverflowRows)) {
      flush();
    }
    currentIds.push(row.rowId);
    currentBytes += row.payloadBytes;
  }
  flush();
  return batches;
}

function classifyBackpressure(
  pendingQueueDepth: number,
  incomingCount: number,
  maxQueueDepth: number
): BqBackpressureAction {
  const projectedRatio = (pendingQueueDepth + incomingCount) / Math.max(1, maxQueueDepth);
  if (projectedRatio >= 1) return 'shed_to_dlq';
  if (projectedRatio >= 0.75) return 'throttle_batch';
  return 'accept';
}

export function planBigQueryStorageWrite(input: BqWritePlannerInput): BqStorageWritePlan {
  const maxBatchBytes = Math.max(1024, input.maxBatchBytes ?? DEFAULT_MAX_BATCH_BYTES);
  const maxBatchRows = Math.max(1, input.maxBatchRows ?? DEFAULT_MAX_BATCH_ROWS);
  const maxArrayCardinality = Math.max(
    1,
    input.schema.maxArrayCardinality ?? DEFAULT_MAX_ARRAY_CARDINALITY
  );
  const requiredSet = new Set(input.schema.requiredColumns);
  const allowedSet = new Set(input.schema.allowedColumns);

  const validRows: BqRowCandidate[] = [];
  const deadLetterRows: BqDeadLetterRow[] = [];
  const driftSet = new Set<string>();

  for (const row of input.rows) {
    const { reasons, unknownColumns } = validateRow(
      row,
      requiredSet,
      allowedSet,
      maxArrayCardinality,
      maxBatchBytes
    );
    for (const col of unknownColumns) driftSet.add(col);
    if (reasons.length > 0) {
      deadLetterRows.push({ rowId: row.rowId, reasons });
    } else {
      validRows.push(row);
    }
  }

  const batches = packRowsIntoBatches(validRows, maxBatchBytes, maxBatchRows);
  const acceptedBytes = validRows.reduce((sum, r) => sum + r.payloadBytes, 0);
  const gb = acceptedBytes / BYTES_PER_GB;
  const estimatedLegacyInsertAllUsd = Number((gb * LEGACY_INSERT_ALL_USD_PER_GB).toFixed(6));
  const estimatedStorageWriteUsd = Number((gb * STORAGE_WRITE_USD_PER_GB).toFixed(6));
  const estimatedSavingsPct =
    acceptedBytes > 0
      ? Number(
          (
            ((LEGACY_INSERT_ALL_USD_PER_GB - STORAGE_WRITE_USD_PER_GB) /
              LEGACY_INSERT_ALL_USD_PER_GB) *
            100
          ).toFixed(1)
        )
      : 0;

  return {
    tableId: input.schema.tableId,
    streamMode: 'committed_exactly_once',
    batches,
    deadLetterRows,
    driftColumns: Array.from(driftSet).sort(),
    backpressureAction: classifyBackpressure(
      input.pendingQueueDepth ?? 0,
      validRows.length,
      input.maxQueueDepth ?? DEFAULT_MAX_QUEUE_DEPTH
    ),
    acceptedRows: validRows.length,
    acceptedBytes,
    estimatedLegacyInsertAllUsd,
    estimatedStorageWriteUsd,
    estimatedSavingsPct,
  };
}
