/**
 * Frontier Admin Route: BigQuery Storage Write API Batching & Backpressure Planner.
 *
 * Mounted behind `requireAdmin` at `POST /api/admin/batch/bq-write-plan`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  planBigQueryStorageWrite,
  type BqRowCandidate,
  type BqSchemaContract,
} from '../../../services/platform/bq-storage-write-planner.js';

interface BqWritePlanBody {
  schema?: Partial<BqSchemaContract>;
  rows?: unknown;
  maxBatchBytes?: number;
  maxBatchRows?: number;
  pendingQueueDepth?: number;
  maxQueueDepth?: number;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function parseRowCandidates(raw: unknown): BqRowCandidate[] | null {
  if (!Array.isArray(raw)) return null;
  const rows: BqRowCandidate[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.rowId !== 'string' ||
      typeof candidate.payloadBytes !== 'number' ||
      typeof candidate.maxArrayLength !== 'number' ||
      !isStringArray(candidate.columns)
    ) {
      return null;
    }
    rows.push({
      rowId: candidate.rowId,
      payloadBytes: candidate.payloadBytes,
      columns: candidate.columns,
      maxArrayLength: candidate.maxArrayLength,
    });
  }
  return rows;
}

export async function handleFrontierBqWritePlanRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<BqWritePlanBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const { schema } = body;
  if (
    schema === undefined ||
    typeof schema.tableId !== 'string' ||
    schema.tableId.trim() === '' ||
    !isStringArray(schema.requiredColumns) ||
    !isStringArray(schema.allowedColumns)
  ) {
    sendError(res, 'schema with tableId, requiredColumns, and allowedColumns is required', 400);
    return true;
  }

  const rows = parseRowCandidates(body.rows);
  if (rows === null) {
    sendError(res, 'rows must be an array of {rowId, payloadBytes, columns, maxArrayLength}', 400);
    return true;
  }

  const plan = planBigQueryStorageWrite({
    schema: {
      tableId: schema.tableId.trim(),
      requiredColumns: schema.requiredColumns,
      allowedColumns: schema.allowedColumns,
      maxArrayCardinality: schema.maxArrayCardinality,
    },
    rows,
    maxBatchBytes: body.maxBatchBytes,
    maxBatchRows: body.maxBatchRows,
    pendingQueueDepth: body.pendingQueueDepth,
    maxQueueDepth: body.maxQueueDepth,
  });

  sendJSON(res, { plan });
  return true;
}
