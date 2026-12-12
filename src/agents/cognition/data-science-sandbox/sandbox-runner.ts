/**
 * Nature PHA Sandboxed Deterministic Quantitative Runner
 *
 * Executes vetted Python scripts inside an isolated subprocess (`-I -B`,
 * sanitized environment, CPU/FSIZE/RAM limits, Python `ast` allowlist,
 * stripped builtins) and attaches SHA-256 cryptographic provenance receipts.
 *
 * @module agents/cognition/data-science-sandbox/sandbox-runner
 */

import { execFile } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  ALLOWED_SANDBOX_IMPORTS,
  PYTHON_SANDBOX_HARNESS,
  validateSandboxCode,
  type CodePolicyViolation,
} from './code-policy.js';

const execFileAsync = promisify(execFile);
const log = createLogger({ module: 'pha-sandbox-runner' });

const EXECUTOR_VERSION = 'pha-sandbox-v1' as const;
const DEFAULT_TIMEOUT_MS = 2_500;
const MAX_TIMEOUT_MS = 5_000;
const MAX_STDOUT_BYTES = 256 * 1024;
const SHA256_HEX = /^[a-f0-9]{64}$/;

const PYTHON_CANDIDATES = [
  '/usr/bin/python3',
  '/usr/local/bin/python3',
  '/opt/homebrew/bin/python3',
] as const;

const SANITIZED_ENV: NodeJS.ProcessEnv = {
  PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin',
  LC_ALL: 'C',
  LANG: 'C',
  TZ: 'UTC',
  PYTHONDONTWRITEBYTECODE: '1',
  PYTHONHASHSEED: '0',
};

const resolvePythonBinary = (): string => PYTHON_CANDIDATES.find((p) => existsSync(p)) ?? 'python3';

export interface ProvenanceReceipt {
  readonly executorVersion: typeof EXECUTOR_VERSION;
  readonly codeSha256: string;
  readonly inputSchemaHash: string;
  readonly outputSha256: string;
  readonly provenanceDigest: string;
  readonly verifiedNumericOutput: Readonly<Record<string, number>>;
  readonly executionMs: number;
}

interface SandboxExecutionRequest {
  readonly code: string;
  readonly schemaId: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly timeoutMs?: number;
  readonly memoryLimitMb?: number;
  readonly enabled?: boolean;
  readonly env?: Env;
}

type SandboxExecutionResult =
  | { readonly ok: true; readonly receipt: ProvenanceReceipt }
  | {
      readonly ok: false;
      readonly reason: 'flag_disabled' | 'policy_rejected' | 'execution_failed' | 'invalid_output';
      readonly codeSha256: string;
      readonly violations?: readonly CodePolicyViolation[];
    };

type ProvenanceVerificationResult =
  | { readonly valid: true; readonly verifiedNumericOutput: Readonly<Record<string, number>> }
  | { readonly valid: false; readonly reason: string };

const sha256Hex = (value: string): string => createHash('sha256').update(value).digest('hex');

const computeProvenanceDigest = (
  codeSha256: string,
  inputSchemaHash: string,
  outputSha256: string
): string => sha256Hex(`${EXECUTOR_VERSION}:${codeSha256}:${inputSchemaHash}:${outputSha256}`);

const hashesEqual = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

function parseNumericRecord(raw: unknown): Record<string, number> | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return null;
  const out: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    out[key] = value;
  }
  return out;
}

/** Verify a quantitative provenance receipt and reject unverified LLM arithmetic strings. */
export function verifyNumericProvenance(
  candidate: unknown,
  expectedCodeSha256?: string
): ProvenanceVerificationResult {
  if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { valid: false, reason: 'unverified_non_receipt_payload' };
  }
  const r = candidate as Record<string, unknown>;
  if (r.executorVersion !== EXECUTOR_VERSION) {
    return { valid: false, reason: 'invalid_executor_version' };
  }
  if (
    typeof r.codeSha256 !== 'string' ||
    !SHA256_HEX.test(r.codeSha256) ||
    typeof r.inputSchemaHash !== 'string' ||
    !SHA256_HEX.test(r.inputSchemaHash) ||
    typeof r.outputSha256 !== 'string' ||
    !SHA256_HEX.test(r.outputSha256) ||
    typeof r.provenanceDigest !== 'string' ||
    !SHA256_HEX.test(r.provenanceDigest)
  ) {
    return { valid: false, reason: 'malformed_provenance_hashes' };
  }
  if (expectedCodeSha256 && !hashesEqual(r.codeSha256, expectedCodeSha256)) {
    return { valid: false, reason: 'code_sha256_mismatch' };
  }
  const numeric = parseNumericRecord(r.verifiedNumericOutput);
  if (!numeric) return { valid: false, reason: 'invalid_numeric_output' };
  const recomputedOutputHash = sha256Hex(canonicalJson(numeric));
  if (!hashesEqual(r.outputSha256, recomputedOutputHash)) {
    return { valid: false, reason: 'output_sha256_mismatch' };
  }
  const recomputedDigest = computeProvenanceDigest(
    r.codeSha256,
    r.inputSchemaHash,
    recomputedOutputHash
  );
  if (!hashesEqual(r.provenanceDigest, recomputedDigest)) {
    return { valid: false, reason: 'provenance_digest_mismatch' };
  }
  return { valid: true, verifiedNumericOutput: numeric };
}

/** Execute a deterministic Python script in the isolated Nature PHA sandbox. */
export async function runSandboxedAnalysis(
  request: SandboxExecutionRequest
): Promise<SandboxExecutionResult> {
  const policy = validateSandboxCode(request.code);
  if (!policy.allowed) {
    return {
      ok: false,
      reason: 'policy_rejected',
      codeSha256: policy.codeSha256,
      violations: policy.violations,
    };
  }
  if (!(request.enabled ?? flagOn('PHA_DATA_SCIENCE_SANDBOX', request.env))) {
    return { ok: false, reason: 'flag_disabled', codeSha256: policy.codeSha256 };
  }

  const inputSchemaHash = sha256Hex(
    canonicalJson({ schemaId: request.schemaId, data: request.data })
  );
  const timeoutMs = Math.min(
    MAX_TIMEOUT_MS,
    Math.max(250, request.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  );
  const stdinPayload = JSON.stringify({
    code: request.code,
    data: request.data,
    allowedImports: [...ALLOWED_SANDBOX_IMPORTS],
    cpuLimitSec: Math.max(1, Math.ceil(timeoutMs / 1_000)),
    memoryLimitMb: request.memoryLimitMb ?? 128,
  });

  const startedAt = Date.now();
  try {
    const childPromise = execFileAsync(
      resolvePythonBinary(),
      ['-I', '-B', '-c', PYTHON_SANDBOX_HARNESS],
      {
        env: SANITIZED_ENV,
        timeout: timeoutMs,
        maxBuffer: MAX_STDOUT_BYTES,
        killSignal: 'SIGKILL',
      }
    );
    childPromise.child.stdin?.end(stdinPayload);
    const { stdout } = await childPromise;
    const executionMs = Date.now() - startedAt;
    const parsed = parseNumericRecord(JSON.parse(stdout));
    if (!parsed) {
      log.warn(
        { codeSha256Prefix: policy.codeSha256.slice(0, 12) },
        'Sandbox invalid numeric output'
      );
      return { ok: false, reason: 'invalid_output', codeSha256: policy.codeSha256 };
    }
    const outputSha256 = sha256Hex(canonicalJson(parsed));
    const provenanceDigest = computeProvenanceDigest(
      policy.codeSha256,
      inputSchemaHash,
      outputSha256
    );
    log.info(
      {
        status: 'ok',
        codeSha256Prefix: policy.codeSha256.slice(0, 12),
        inputSchemaHashPrefix: inputSchemaHash.slice(0, 12),
        executionMs,
        metricCount: Object.keys(parsed).length,
      },
      'Completed PHA sandbox quantitative analysis'
    );
    return {
      ok: true,
      receipt: {
        executorVersion: EXECUTOR_VERSION,
        codeSha256: policy.codeSha256,
        inputSchemaHash,
        outputSha256,
        provenanceDigest,
        verifiedNumericOutput: parsed,
        executionMs,
      },
    };
  } catch {
    log.warn(
      {
        status: 'execution_failed',
        codeSha256Prefix: policy.codeSha256.slice(0, 12),
        executionMs: Date.now() - startedAt,
      },
      'PHA sandbox execution failed'
    );
    return { ok: false, reason: 'execution_failed', codeSha256: policy.codeSha256 };
  }
}
