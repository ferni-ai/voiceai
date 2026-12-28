/**
 * BigQuery Storage Write API adapter for `ferni_events` (`BQ_STORAGE_WRITE_API=on`).
 *
 * Replaces legacy `tabledata.insertAll` streaming inserts with chunked,
 * backpressure-aware Storage Write API default-stream appends (`_default`),
 * deterministic exponential backoff on transient 429/503 responses, and clean
 * fallback to `insertAll` if Storage Write is unavailable in an environment.
 *
 * Strictly zero-PII: error shapes never log or forward row payloads.
 *
 * @module services/analytics/bq-storage-write-transport
 */

import { setTimeout as sleep } from 'node:timers/promises';

import type { AuthClient } from 'google-auth-library';

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { BqTable, BqTransport } from './bq-events.js';

const log = createLogger({ module: 'bq-storage-write' });

const WRITE_SCOPE = 'https://www.googleapis.com/auth/bigquery.insertdata';
const MAX_ROWS_PER_APPEND = 500;
const MAX_BYTES_PER_APPEND = 8 * 1024 * 1024; // 8 MiB (< 10 MiB gRPC/REST append limit)
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRIES = 2;
const BASE_BACKOFF_MS = 150;

interface StorageWriteRowError {
  readonly rowIndex: number;
  readonly code?: string;
  readonly message?: string;
}

interface StorageWriteAppendReply {
  readonly rowErrors?: readonly StorageWriteRowError[];
}

type StorageWriteHttpSender = (
  url: string,
  payload: { readonly rows: ReadonlyArray<Record<string, unknown>>; readonly traceId?: string },
  timeoutMs: number
) => Promise<StorageWriteAppendReply>;

interface StorageWriteTransportOptions {
  readonly projectId?: string;
  readonly dataset?: string;
  readonly maxRowsPerAppend?: number;
  readonly maxBytesPerAppend?: number;
  readonly maxRetries?: number;
  readonly baseBackoffMs?: number;
  readonly sender?: StorageWriteHttpSender;
  readonly fallback?: BqTransport;
}

function defaultStreamUrl(projectId: string, dataset: string, table: BqTable): string {
  return `https://bigquerystorage.googleapis.com/v1/projects/${projectId}/datasets/${dataset}/tables/${table}/streams/_default:appendRows`;
}

/**
 * Partition rows into Storage Write API batches respecting both row-count
 * and serialized byte-size caps.
 */
function chunkRowsForStorageWrite(
  rows: ReadonlyArray<Record<string, unknown>>,
  maxRows = MAX_ROWS_PER_APPEND,
  maxBytes = MAX_BYTES_PER_APPEND
): Array<Array<Record<string, unknown>>> {
  const chunks: Array<Array<Record<string, unknown>>> = [];
  let current: Array<Record<string, unknown>> = [];
  let currentBytes = 0;

  for (const row of rows) {
    const rowBytes = Buffer.byteLength(JSON.stringify(row), 'utf8');
    const wouldExceedCount = current.length >= maxRows;
    const wouldExceedBytes = current.length > 0 && currentBytes + rowBytes > maxBytes;
    if (wouldExceedCount || wouldExceedBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(row);
    currentBytes += rowBytes;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function isRetryableStatus(error: unknown): boolean {
  const e = error as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  const status = Number(e?.response?.status ?? e?.status ?? e?.code ?? 0);
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

/** Row errors from a reply, or none when the reply carries no array of them. */
function rowErrorsOf(reply: StorageWriteAppendReply | undefined): readonly StorageWriteRowError[] {
  const rowErrors: unknown = reply?.rowErrors;
  return Array.isArray(rowErrors) ? (rowErrors as readonly StorageWriteRowError[]) : [];
}

interface RetryPolicy {
  readonly maxRetries: number;
  readonly baseBackoffMs: number;
}

type AttemptOutcome = { readonly sent: true } | { readonly sent: false; readonly error: unknown };

/**
 * Run one append, retrying transient failures with exponential backoff.
 * Attempts are sequential by design: each retry depends on the previous
 * attempt's outcome, so this recurses instead of looping over awaits.
 */
async function attemptWithRetry(
  append: () => Promise<void>,
  policy: RetryPolicy,
  attempt = 0,
  lastError: unknown = null
): Promise<AttemptOutcome> {
  if (attempt > policy.maxRetries) return { sent: false, error: lastError };
  try {
    await append();
    return { sent: true };
  } catch (err) {
    if (!isRetryableStatus(err) || attempt === policy.maxRetries) {
      return { sent: false, error: err };
    }
    await sleep(policy.baseBackoffMs * 2 ** attempt, undefined, { ref: false });
    return attemptWithRetry(append, policy, attempt + 1, err);
  }
}

let cachedAuthClient: Promise<AuthClient> | null = null;

async function defaultHttpSender(
  url: string,
  payload: { readonly rows: ReadonlyArray<Record<string, unknown>>; readonly traceId?: string },
  timeoutMs: number
): Promise<StorageWriteAppendReply> {
  cachedAuthClient ??= import('google-auth-library')
    .then(async ({ GoogleAuth }) => new GoogleAuth({ scopes: [WRITE_SCOPE] }).getClient())
    .catch((err: unknown) => {
      cachedAuthClient = null;
      throw err;
    });

  const client = await cachedAuthClient;
  const res = await client.request<StorageWriteAppendReply>({
    url,
    method: 'POST',
    timeout: timeoutMs,
    data: {
      jsonRows: {
        rows: payload.rows,
      },
      traceId: payload.traceId ?? 'ferni-bq-storage-write',
    },
  });
  return res.data ?? {};
}

/**
 * Create a `BqTransport` backed by BigQuery Storage Write API `_default` stream.
 */
function createBqStorageWriteTransport(options: StorageWriteTransportOptions = {}): BqTransport {
  const projectId = options.projectId ?? 'johnb-2025';
  const dataset = options.dataset ?? 'ferni_events';
  const maxRows = options.maxRowsPerAppend ?? MAX_ROWS_PER_APPEND;
  const maxBytes = options.maxBytesPerAppend ?? MAX_BYTES_PER_APPEND;
  const policy: RetryPolicy = {
    maxRetries: options.maxRetries ?? MAX_RETRIES,
    baseBackoffMs: options.baseBackoffMs ?? BASE_BACKOFF_MS,
  };
  const sender = options.sender ?? defaultHttpSender;

  return async (table, rows) => {
    if (rows.length === 0) return {};

    const url = defaultStreamUrl(projectId, dataset, table);
    const chunks = chunkRowsForStorageWrite(rows, maxRows, maxBytes);
    const insertErrors: Array<{ index: number; errors: Array<{ reason: string }> }> = [];

    const appendChunk = async (
      chunk: ReadonlyArray<Record<string, unknown>>,
      rowOffset: number
    ): Promise<void> => {
      const reply = await sender(url, { rows: chunk }, REQUEST_TIMEOUT_MS);
      for (const rowErr of rowErrorsOf(reply)) {
        insertErrors.push({
          index: rowOffset + rowErr.rowIndex,
          errors: [{ reason: rowErr.code ?? 'storage_write_rejected' }],
        });
      }
    };

    // Chunks go out strictly in order: row error indexes are offsets into
    // `rows`, and a failed chunk hands every row from its offset onward to
    // the fallback. So this recurses chunk by chunk rather than Promise.all.
    const appendFrom = async (chunkIndex: number, rowOffset: number): ReturnType<BqTransport> => {
      if (chunkIndex >= chunks.length) {
        return insertErrors.length > 0 ? { insertErrors } : {};
      }
      const chunk = chunks[chunkIndex];
      const outcome = await attemptWithRetry(async () => appendChunk(chunk, rowOffset), policy);
      if (!outcome.sent) {
        if (options.fallback) {
          log.warn(
            { table, chunkSize: chunk.length },
            'Storage Write API append failed; falling back to legacy insertAll'
          );
          return options.fallback(table, rows.slice(rowOffset));
        }
        throw outcome.error;
      }
      return appendFrom(chunkIndex + 1, rowOffset + chunk.length);
    };

    return appendFrom(0, 0);
  };
}

/**
 * Resolve the active BigQuery write transport based on `BQ_STORAGE_WRITE_API`.
 */
export function selectBqWriteTransport(
  legacyInsertAll: BqTransport,
  env: Env = process.env,
  options: Omit<StorageWriteTransportOptions, 'fallback'> = {}
): BqTransport {
  if (!flagOn('BQ_STORAGE_WRITE_API', env)) {
    return legacyInsertAll;
  }
  return createBqStorageWriteTransport({ ...options, fallback: legacyInsertAll });
}
