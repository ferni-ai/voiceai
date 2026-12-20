/**
 * Tests for BigQuery Storage Write API & Telemetry Schema-Cap Auditor
 */

import { describe, it, expect } from 'vitest';
import { auditBqStorageWriteBatches } from '../bq-storage-write-auditor.js';

describe('auditBqStorageWriteBatches', () => {
  it('passes compliant Storage Write API committed batches with bounded repeated fields', () => {
    const report = auditBqStorageWriteBatches({
      batches: [
        {
          batchId: 'b1',
          tableName: 'ferni_events.call_events',
          writeMode: 'storage_write_committed',
          rowCount: 250,
          payloadBytes: 512_000,
          maxRepeatedFieldItems: 42,
          hasIdempotentOffset: true,
          deadLetterRows: 0,
        },
      ],
    });

    expect(report.status).toBe('compliant');
    expect(report.storageWriteAdoptionRate).toBe(1);
    expect(report.capBreachCount).toBe(0);
    expect(report.findings).toHaveLength(0);
  });

  it('flags legacy insertAll and >200 active-flag repeated-field cap blowups', () => {
    const report = auditBqStorageWriteBatches({
      batches: [
        {
          batchId: 'b-legacy',
          tableName: 'ferni_events.call_events',
          writeMode: 'legacy_insert_all',
          rowCount: 100,
          payloadBytes: 200_000,
          maxRepeatedFieldItems: 245,
          hasIdempotentOffset: false,
          deadLetterRows: 0,
        },
      ],
    });

    expect(report.status).toBe('non_compliant');
    expect(report.legacyBatchCount).toBe(1);
    expect(report.capBreachCount).toBe(1);
    const codes = report.findings.map((f) => f.code);
    expect(codes).toContain('LEGACY_INSERT_ALL');
    expect(codes).toContain('REPEATED_FIELD_CAP_BREACH');
  });

  it('catches oversized gRPC batch payloads and elevated dead-letter ratios', () => {
    const report = auditBqStorageWriteBatches({
      batches: [
        {
          batchId: 'b-big',
          tableName: 'ferni_events.eval_results',
          writeMode: 'storage_write_default',
          rowCount: 100,
          payloadBytes: 12 * 1024 * 1024,
          maxRepeatedFieldItems: 12,
          hasIdempotentOffset: false,
          deadLetterRows: 5,
        },
      ],
    });

    expect(report.status).toBe('non_compliant');
    const codes = report.findings.map((f) => f.code);
    expect(codes).toContain('BATCH_PAYLOAD_OVERSIZED');
    expect(codes).toContain('DEAD_LETTER_RATE_HIGH');
    expect(report.deadLetterRate).toBe(0.05);
  });

  it('emits warnings_only when committed stream lacks monotonic offset', () => {
    const report = auditBqStorageWriteBatches({
      batches: [
        {
          batchId: 'b-warn',
          tableName: 'ferni_events.turn_metrics',
          writeMode: 'storage_write_committed',
          rowCount: 50,
          payloadBytes: 64_000,
          maxRepeatedFieldItems: 10,
          hasIdempotentOffset: false,
          deadLetterRows: 0,
        },
      ],
    });

    expect(report.status).toBe('warnings_only');
    expect(report.findings[0].code).toBe('MISSING_IDEMPOTENT_OFFSET');
  });
});
