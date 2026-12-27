/**
 * Authenticated read-only BigQuery REST query runner and zero-PII error/cell
 * parsers for SRE burn-rate and trace waterfall queries.
 *
 * @module services/sre/burn-rate-bigquery
 */
import type { AuthClient } from 'google-auth-library';

const BQ_READ_SCOPE = 'https://www.googleapis.com/auth/bigquery.readonly';
const PROJECT_ID_RE = /^[a-z][a-z0-9-]{4,29}$/;

export interface BqQueryParam {
  readonly name: string;
  readonly type: 'STRING' | 'INT64';
  readonly value: string;
}

export type BqRowCells = ReadonlyArray<string | null>;
export type BqQueryRunner = (
  sql: string,
  params: readonly BqQueryParam[],
  timeoutMs: number
) => Promise<readonly BqRowCells[]>;

interface BqQueryResponse {
  readonly jobComplete?: boolean;
  readonly errors?: readonly unknown[];
  readonly rows?: ReadonlyArray<{ readonly f?: ReadonlyArray<{ readonly v?: string | null }> }>;
}

/** Sanitized error carrying only a safe machine code (zero PII / row payloads). */
export class SourceUnavailableError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'SourceUnavailableError';
    this.code = code;
  }
}

/** Converts an unknown failure into a short zero-PII error code. */
export function sanitizeErrorCode(error: unknown): string {
  if (error instanceof SourceUnavailableError) return error.code;
  if (typeof error === 'object' && error !== null) {
    const record = error as { code?: unknown; status?: unknown; response?: { status?: unknown } };
    const status = record.response?.status ?? record.status ?? record.code;
    if (typeof status === 'number' && Number.isFinite(status)) {
      return `source_http_${Math.trunc(status)}`;
    }
    if (typeof status === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(status)) {
      return `source_${status.toLowerCase()}`;
    }
  }
  return 'source_query_failed';
}

export function assertValidProjectId(projectId: string): string {
  if (!PROJECT_ID_RE.test(projectId)) {
    throw new SourceUnavailableError('invalid_project_id');
  }
  return projectId;
}

export function parseNonNegInt(cell: string | null | undefined): number {
  if (cell === null || cell === undefined || cell === '') {
    throw new SourceUnavailableError('bigquery_malformed_count');
  }
  const n = Number(cell);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
    throw new SourceUnavailableError('bigquery_malformed_count');
  }
  return n;
}

export function parseOptionalMetric(cell: string | null | undefined): number | null {
  if (cell === null || cell === undefined || cell === '') return null;
  const n = Number(cell);
  if (!Number.isFinite(n) || n < 0) {
    throw new SourceUnavailableError('bigquery_malformed_metric');
  }
  return Math.round(n * 100) / 100;
}

let cachedBqClient: Promise<AuthClient> | null = null;

async function getBqAuthClient(): Promise<AuthClient> {
  if (!cachedBqClient) {
    cachedBqClient = (async () => {
      try {
        const { GoogleAuth } = await import('google-auth-library');
        return await new GoogleAuth({ scopes: [BQ_READ_SCOPE] }).getClient();
      } catch (error: unknown) {
        cachedBqClient = null;
        throw error;
      }
    })();
  }
  return cachedBqClient;
}

/** Executes one parameterized read-only BigQuery SQL query over REST. */
export function createBigQueryRunner(projectId: string): BqQueryRunner {
  const safeProject = assertValidProjectId(projectId);
  const url = `https://bigquery.googleapis.com/bigquery/v2/projects/${safeProject}/queries`;

  return async (sql, params, timeoutMs) => {
    const client = await getBqAuthClient();
    const res = await client.request<BqQueryResponse>({
      url,
      method: 'POST',
      timeout: timeoutMs,
      data: {
        query: sql,
        useLegacySql: false,
        timeoutMs: Math.max(1_000, timeoutMs - 500),
        parameterMode: 'NAMED',
        queryParameters: params.map((param) => ({
          name: param.name,
          parameterType: { type: param.type },
          parameterValue: { value: param.value },
        })),
      },
    });
    if (!res.data?.jobComplete || (res.data.errors?.length ?? 0) > 0) {
      throw new SourceUnavailableError('bigquery_query_incomplete');
    }
    return (res.data.rows ?? []).map((row) => (row.f ?? []).map((cell) => cell.v ?? null));
  };
}
