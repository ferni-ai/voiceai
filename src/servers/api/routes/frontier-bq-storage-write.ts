/**
 * Frontier BigQuery Storage Write Audit Route:
 * - POST /api/v1/admin/flags/bq-storage-write-audit
 *
 * Mounted inside `handleAdminFlagsRoutes` AFTER `requireAdmin`.
 *
 * @module servers/api/routes/frontier-bq-storage-write
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditBqStorageWriteBatches,
  type BqWriteBatchSample,
  type BqWriteMode,
} from '../../../services/platform/bq-storage-write-auditor.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const VALID_MODES = new Set<BqWriteMode>([
  'storage_write_committed',
  'storage_write_default',
  'legacy_insert_all',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseBatch(raw: unknown): BqWriteBatchSample | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.batchId !== 'string' ||
    typeof rec.tableName !== 'string' ||
    typeof rec.writeMode !== 'string' ||
    !VALID_MODES.has(rec.writeMode as BqWriteMode) ||
    !isFiniteNumber(rec.rowCount) ||
    !isFiniteNumber(rec.payloadBytes) ||
    !isFiniteNumber(rec.maxRepeatedFieldItems) ||
    typeof rec.hasIdempotentOffset !== 'boolean' ||
    !isFiniteNumber(rec.deadLetterRows)
  ) {
    return null;
  }

  return {
    batchId: rec.batchId,
    tableName: rec.tableName,
    writeMode: rec.writeMode as BqWriteMode,
    rowCount: rec.rowCount,
    payloadBytes: rec.payloadBytes,
    maxRepeatedFieldItems: rec.maxRepeatedFieldItems,
    hasIdempotentOffset: rec.hasIdempotentOffset,
    deadLetterRows: rec.deadLetterRows,
  };
}

export async function handleFrontierBqStorageWriteRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/v1/admin/flags/bq-storage-write-audit') return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const body = parsed as Record<string, unknown>;
  if (!Array.isArray(body.batches) || body.batches.length > 200) {
    sendJson(res, 400, { error: 'batches must be an array of at most 200 entries' });
    return true;
  }

  const batches: BqWriteBatchSample[] = [];
  for (const rawBatch of body.batches) {
    const batch = parseBatch(rawBatch);
    if (batch === null) {
      sendJson(res, 400, { error: 'Invalid batch entry in batches array' });
      return true;
    }
    batches.push(batch);
  }

  const report = auditBqStorageWriteBatches({
    batches,
    maxRepeatedItemsCap: isFiniteNumber(body.maxRepeatedItemsCap)
      ? body.maxRepeatedItemsCap
      : undefined,
    maxBatchBytes: isFiniteNumber(body.maxBatchBytes) ? body.maxBatchBytes : undefined,
    maxDeadLetterRate: isFiniteNumber(body.maxDeadLetterRate) ? body.maxDeadLetterRate : undefined,
  });
  sendJson(res, 200, { success: true, report });
  return true;
}
