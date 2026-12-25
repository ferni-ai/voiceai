/**
 * Cryptographic Attestation Verifier for GCP A3 Confidential VMs
 * (Intel TDX + NVIDIA H100 Confidential Computing).
 *
 * Supports Ed25519 and HMAC-SHA256 attestation quotes with strict fail-closed
 * validation of provider, TDX MRTD, H100 measurement, nonce freshness,
 * workload binding, and quote expiration. Zero PII is ever logged.
 *
 * @module security/confidential-tee/attestation-verifier
 */

import { createHmac, timingSafeEqual, verify } from 'node:crypto';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'tee-attestation-verifier' });

const EXPECTED_TEE_PROVIDER = 'gcp-a3-tdx-h100';
const DEFAULT_MAX_QUOTE_TTL_MS = 300_000;
const CLOCK_SKEW_MS = 5_000;

type TeeSignatureAlg = 'ed25519' | 'hmac-sha256';

export interface TeeAttestationQuote {
  readonly quoteId: string;
  readonly provider: string;
  readonly tdxMrtd: string;
  readonly h100Measurement: string;
  readonly nonce: string;
  readonly workloadHash: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly keyId: string;
  readonly signatureAlg: TeeSignatureAlg;
  readonly signatureHex: string;
}

export interface TeeTrustPolicy {
  readonly allowedTdxMrtds: readonly string[];
  readonly allowedH100Measurements: readonly string[];
  readonly ed25519PublicKeys?: Readonly<Record<string, string>>;
  readonly hmacSecrets?: Readonly<Record<string, string>>;
  readonly maxQuoteTtlMs?: number;
}

export type TeeAttestationReasonCode =
  | 'ATTESTATION_VERIFIED'
  | 'INVALID_PROVIDER'
  | 'MISSING_REQUIRED_FIELDS'
  | 'NONCE_MISMATCH'
  | 'WORKLOAD_HASH_MISMATCH'
  | 'UNTRUSTED_TDX_MEASUREMENT'
  | 'UNTRUSTED_H100_MEASUREMENT'
  | 'QUOTE_NOT_YET_VALID'
  | 'QUOTE_EXPIRED'
  | 'QUOTE_TTL_EXCEEDED'
  | 'UNKNOWN_KEY_ID'
  | 'INVALID_SIGNATURE';

export interface TeeAttestationReceipt {
  readonly quoteId: string;
  readonly provider: string;
  readonly tdxMrtdPrefix: string;
  readonly h100MeasurementPrefix: string;
  readonly signatureAlg: TeeSignatureAlg;
  readonly verifiedAtIso: string;
  readonly verifyLatencyMs: number;
}

interface TeeAttestationVerification {
  readonly valid: boolean;
  readonly reasonCode: TeeAttestationReasonCode;
  readonly verifyLatencyMs: number;
  readonly receipt?: TeeAttestationReceipt;
}

function canonicalQuotePayload(quote: Omit<TeeAttestationQuote, 'signatureHex'>): string {
  return [
    quote.quoteId,
    quote.provider,
    quote.tdxMrtd,
    quote.h100Measurement,
    quote.nonce,
    quote.workloadHash,
    String(quote.issuedAtMs),
    String(quote.expiresAtMs),
    quote.keyId,
    quote.signatureAlg,
  ].join('|');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function isHexString(value: string): boolean {
  return value.length > 0 && value.length % 2 === 0 && /^[0-9a-f]+$/i.test(value);
}

function verifySignature(
  quote: TeeAttestationQuote,
  policy: TeeTrustPolicy
): TeeAttestationReasonCode | null {
  if (!isHexString(quote.signatureHex)) return 'INVALID_SIGNATURE';
  const payload = Buffer.from(canonicalQuotePayload(quote), 'utf8');
  const sigBytes = Buffer.from(quote.signatureHex, 'hex');

  if (quote.signatureAlg === 'ed25519') {
    const pubKey = policy.ed25519PublicKeys?.[quote.keyId];
    if (!pubKey) return 'UNKNOWN_KEY_ID';
    try {
      const ok = verify(null, payload, pubKey, sigBytes);
      return ok ? null : 'INVALID_SIGNATURE';
    } catch {
      return 'INVALID_SIGNATURE';
    }
  }

  const secret = policy.hmacSecrets?.[quote.keyId];
  if (!secret) return 'UNKNOWN_KEY_ID';
  const expected = createHmac('sha256', secret).update(payload).digest();
  if (expected.length !== sigBytes.length) return 'INVALID_SIGNATURE';
  return timingSafeEqual(expected, sigBytes) ? null : 'INVALID_SIGNATURE';
}

function finish(
  quote: TeeAttestationQuote,
  startedNs: bigint,
  valid: boolean,
  reasonCode: TeeAttestationReasonCode,
  nowMs: number
): TeeAttestationVerification {
  const verifyLatencyMs = Math.round(Number(process.hrtime.bigint() - startedNs) / 10_000) / 100;
  const receipt: TeeAttestationReceipt | undefined = valid
    ? {
        quoteId: quote.quoteId,
        provider: quote.provider,
        tdxMrtdPrefix: quote.tdxMrtd.slice(0, 12),
        h100MeasurementPrefix: quote.h100Measurement.slice(0, 12),
        signatureAlg: quote.signatureAlg,
        verifiedAtIso: new Date(nowMs).toISOString(),
        verifyLatencyMs,
      }
    : undefined;

  const meta = {
    quoteId: quote.quoteId || 'missing',
    provider: quote.provider || 'missing',
    signatureAlg: quote.signatureAlg,
    valid,
    reasonCode,
    verifyLatencyMs,
  };
  if (!valid) log.warn(meta, 'TEE attestation verification failed closed');
  else log.info(meta, 'TEE attestation verified');
  return { valid, reasonCode, verifyLatencyMs, receipt };
}

interface VerifyAttestationInput {
  readonly quote: TeeAttestationQuote;
  readonly policy: TeeTrustPolicy;
  readonly expectedNonce: string;
  readonly expectedWorkloadHash?: string;
  readonly nowMs?: number;
}

/**
 * Strictly verifies a GCP A3 TDX + H100 Confidential Computing quote.
 * Fails closed on any missing field, measurement mismatch, replay, expiry, or
 * invalid cryptographic signature.
 */
export function verifyTeeAttestation(input: VerifyAttestationInput): TeeAttestationVerification {
  const startedNs = process.hrtime.bigint();
  const nowMs = input.nowMs ?? Date.now();
  const { quote, policy } = input;

  if (
    !quote.quoteId ||
    !quote.tdxMrtd ||
    !quote.h100Measurement ||
    !quote.nonce ||
    !quote.workloadHash ||
    !quote.keyId ||
    !quote.signatureHex
  ) {
    return finish(quote, startedNs, false, 'MISSING_REQUIRED_FIELDS', nowMs);
  }
  if (quote.provider !== EXPECTED_TEE_PROVIDER) {
    return finish(quote, startedNs, false, 'INVALID_PROVIDER', nowMs);
  }
  if (!constantTimeStringEqual(quote.nonce, input.expectedNonce)) {
    return finish(quote, startedNs, false, 'NONCE_MISMATCH', nowMs);
  }
  if (
    input.expectedWorkloadHash &&
    !constantTimeStringEqual(quote.workloadHash, input.expectedWorkloadHash)
  ) {
    return finish(quote, startedNs, false, 'WORKLOAD_HASH_MISMATCH', nowMs);
  }
  if (!policy.allowedTdxMrtds.includes(quote.tdxMrtd)) {
    return finish(quote, startedNs, false, 'UNTRUSTED_TDX_MEASUREMENT', nowMs);
  }
  if (!policy.allowedH100Measurements.includes(quote.h100Measurement)) {
    return finish(quote, startedNs, false, 'UNTRUSTED_H100_MEASUREMENT', nowMs);
  }
  if (quote.issuedAtMs > nowMs + CLOCK_SKEW_MS) {
    return finish(quote, startedNs, false, 'QUOTE_NOT_YET_VALID', nowMs);
  }
  if (nowMs >= quote.expiresAtMs) {
    return finish(quote, startedNs, false, 'QUOTE_EXPIRED', nowMs);
  }
  const maxTtl = policy.maxQuoteTtlMs ?? DEFAULT_MAX_QUOTE_TTL_MS;
  if (quote.expiresAtMs - quote.issuedAtMs > maxTtl || quote.expiresAtMs <= quote.issuedAtMs) {
    return finish(quote, startedNs, false, 'QUOTE_TTL_EXCEEDED', nowMs);
  }

  const sigErr = verifySignature(quote, policy);
  if (sigErr) {
    return finish(quote, startedNs, false, sigErr, nowMs);
  }
  return finish(quote, startedNs, true, 'ATTESTATION_VERIFIED', nowMs);
}
