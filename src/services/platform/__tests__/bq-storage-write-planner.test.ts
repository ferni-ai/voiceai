import { describe, expect, it } from 'vitest';
import { planBigQueryStorageWrite } from '../bq-storage-write-planner.js';

const BASE_SCHEMA = {
  tableId: 'ferni_events.call_events',
  requiredColumns: ['call_id', 'event_type', 'timestamp'],
  allowedColumns: ['call_id', 'event_type', 'timestamp', 'flags'],
  maxArrayCardinality: 200,
};

describe('bq-storage-write-planner', () => {
  it('packs valid rows into byte-bounded Storage Write batches with 50% cost savings', () => {
    const plan = planBigQueryStorageWrite({
      schema: BASE_SCHEMA,
      maxBatchBytes: 2048,
      maxBatchRows: 10,
      rows: [
        {
          rowId: 'r1',
          payloadBytes: 900,
          columns: ['call_id', 'event_type', 'timestamp'],
          maxArrayLength: 12,
        },
        {
          rowId: 'r2',
          payloadBytes: 900,
          columns: ['call_id', 'event_type', 'timestamp'],
          maxArrayLength: 18,
        },
        {
          rowId: 'r3',
          payloadBytes: 900,
          columns: ['call_id', 'event_type', 'timestamp'],
          maxArrayLength: 5,
        },
      ],
    });

    expect(plan.streamMode).toBe('committed_exactly_once');
    expect(plan.batches).toHaveLength(2);
    expect(plan.batches[0]?.rowIds).toEqual(['r1', 'r2']);
    expect(plan.batches[1]?.rowIds).toEqual(['r3']);
    expect(plan.deadLetterRows).toEqual([]);
    expect(plan.estimatedSavingsPct).toBe(50);
    expect(plan.backpressureAction).toBe('accept');
  });

  it('routes rows exceeding the 200-item array cap to dead-letter queue', () => {
    const plan = planBigQueryStorageWrite({
      schema: BASE_SCHEMA,
      rows: [
        {
          rowId: 'bloated-flags',
          payloadBytes: 4096,
          columns: ['call_id', 'event_type', 'timestamp', 'flags'],
          maxArrayLength: 255,
        },
      ],
    });

    expect(plan.acceptedRows).toBe(0);
    expect(plan.deadLetterRows).toHaveLength(1);
    expect(plan.deadLetterRows[0]?.reasons).toContain('array_cardinality_exceeded:255>200');
  });

  it('detects missing required columns and schema-drift columns', () => {
    const plan = planBigQueryStorageWrite({
      schema: BASE_SCHEMA,
      rows: [
        {
          rowId: 'drift-row',
          payloadBytes: 512,
          columns: ['call_id', 'legacy_debug_blob'],
          maxArrayLength: 2,
        },
      ],
    });

    expect(plan.driftColumns).toEqual(['legacy_debug_blob']);
    expect(plan.deadLetterRows[0]?.reasons).toContain('missing_required_column:event_type');
    expect(plan.deadLetterRows[0]?.reasons).toContain('schema_drift_columns:legacy_debug_blob');
  });

  it('escalates backpressure to throttle_batch and shed_to_dlq under queue pressure', () => {
    const throttle = planBigQueryStorageWrite({
      schema: BASE_SCHEMA,
      pendingQueueDepth: 800,
      maxQueueDepth: 1000,
      rows: [
        {
          rowId: 'r1',
          payloadBytes: 256,
          columns: ['call_id', 'event_type', 'timestamp'],
          maxArrayLength: 1,
        },
      ],
    });
    const shed = planBigQueryStorageWrite({
      schema: BASE_SCHEMA,
      pendingQueueDepth: 1000,
      maxQueueDepth: 1000,
      rows: [
        {
          rowId: 'r1',
          payloadBytes: 256,
          columns: ['call_id', 'event_type', 'timestamp'],
          maxArrayLength: 1,
        },
      ],
    });

    expect(throttle.backpressureAction).toBe('throttle_batch');
    expect(shed.backpressureAction).toBe('shed_to_dlq');
  });
});
