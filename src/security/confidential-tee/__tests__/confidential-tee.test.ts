import { generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const capturedLogs: Array<{ module: string; level: string; args: unknown[] }> = [];

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (opts: { module?: string } | string) => {
      const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
      return {
        debug: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'debug', args }),
        info: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'info', args }),
        warn: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'warn', args }),
        error: (...args: unknown[]) => capturedLogs.push({ module: mod, level: 'error', args }),
      };
    },
  };
});

import {
  createLocalAttestedTransport,
  EXPECTED_TEE_PROVIDER,
  signAttestationQuote,
} from './tee-test-helpers.js';
import { verifyTeeAttestation, type TeeTrustPolicy } from '../attestation-verifier.js';
import { isFerniVaultTeeEnabled, isSensitiveVaultWorkload, routeVaultWorkload } from '../index.js';
import {
  OpenPccClient,
  type OpenPccTransport,
  type SensitiveWorkloadClass,
} from '../openpcc-client.js';

const NOW_MS = 1_765_000_000_000;
const TRUSTED_MRTD = 'tdx_mrtd_gcp_a3_ferni_vault_v1';
const TRUSTED_H100 = 'h100_cc_measurement_ferni_vault_v1';

const PII_SENTINELS = [
  'Sam Rivera',
  'sam.rivera@example.invalid',
  'PRIVATE_HEALTH_DIAGNOSIS_8821',
  'BANK_ACCOUNT_9901',
];

function createTestKeyMaterial(): {
  readonly policy: TeeTrustPolicy;
  readonly privateKeyPem: string;
  readonly hmacSecret: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const hmacSecret = 'ferni-vault-test-hmac-key-fictional';
  return {
    privateKeyPem,
    hmacSecret,
    policy: {
      allowedTdxMrtds: [TRUSTED_MRTD],
      allowedH100Measurements: [TRUSTED_H100],
      ed25519PublicKeys: { 'ed25519-k1': pubPem },
      hmacSecrets: { 'hmac-k1': hmacSecret },
    },
  };
}

describe('Ferni Vault OpenPcc Confidential GPU TEE', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
  });

  it('defaults FERNI_VAULT_OPENPCC_TEE to off with byte-identical passthrough parity', async () => {
    expect(isFerniVaultTeeEnabled({})).toBe(false);
    const standardSpy = vi.fn(async () => 'legacy-path-result');

    const res = await routeVaultWorkload({
      workloadClass: 'health',
      payloadDigest: 'digest_flag_off',
      standardHandler: standardSpy,
      env: {},
    });

    expect(res.ok).toBe(true);
    expect(res.routedToTee).toBe(false);
    expect(res.decision).toBe('flag_off_passthrough');
    expect(res.value).toBe('legacy-path-result');
    expect(standardSpy).toHaveBeenCalledTimes(1);
  });

  it('verifies Ed25519 and HMAC-SHA256 attestation quotes and rejects tampered/expired/untrusted quotes', () => {
    const { policy, privateKeyPem, hmacSecret } = createTestKeyMaterial();
    const baseQuote = {
      quoteId: 'quote_fictional_01',
      provider: EXPECTED_TEE_PROVIDER,
      tdxMrtd: TRUSTED_MRTD,
      h100Measurement: TRUSTED_H100,
      nonce: 'nonce_fictional_abc',
      workloadHash: 'workload_hash_01',
      issuedAtMs: NOW_MS - 1_000,
      expiresAtMs: NOW_MS + 60_000,
      keyId: 'ed25519-k1',
      signatureAlg: 'ed25519' as const,
    };

    const validEd25519 = signAttestationQuote(baseQuote, { alg: 'ed25519', privateKeyPem });
    const edCheck = verifyTeeAttestation({
      quote: validEd25519,
      policy,
      expectedNonce: 'nonce_fictional_abc',
      expectedWorkloadHash: 'workload_hash_01',
      nowMs: NOW_MS,
    });
    expect(edCheck.valid).toBe(true);
    expect(edCheck.receipt?.quoteId).toBe('quote_fictional_01');

    const validHmac = signAttestationQuote(
      {
        ...baseQuote,
        quoteId: 'quote_fictional_02',
        keyId: 'hmac-k1',
        signatureAlg: 'hmac-sha256',
      },
      { alg: 'hmac-sha256', secret: hmacSecret }
    );
    const hmacCheck = verifyTeeAttestation({
      quote: validHmac,
      policy,
      expectedNonce: 'nonce_fictional_abc',
      nowMs: NOW_MS,
    });
    expect(hmacCheck.valid).toBe(true);

    // Tampered signature rejected
    const tampered = {
      ...validEd25519,
      signatureHex: `${validEd25519.signatureHex.slice(0, -2)}ff`,
    };
    const tamperedCheck = verifyTeeAttestation({
      quote: tampered,
      policy,
      expectedNonce: 'nonce_fictional_abc',
      nowMs: NOW_MS,
    });
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.reasonCode).toBe('INVALID_SIGNATURE');

    // Expired quote rejected
    const expired = signAttestationQuote(
      { ...baseQuote, issuedAtMs: NOW_MS - 90_000, expiresAtMs: NOW_MS - 100 },
      { alg: 'ed25519', privateKeyPem }
    );
    const expiredCheck = verifyTeeAttestation({
      quote: expired,
      policy,
      expectedNonce: 'nonce_fictional_abc',
      nowMs: NOW_MS,
    });
    expect(expiredCheck.valid).toBe(false);
    expect(expiredCheck.reasonCode).toBe('QUOTE_EXPIRED');

    // Untrusted TDX MRTD rejected
    const badMrtd = signAttestationQuote(
      { ...baseQuote, tdxMrtd: 'rogue_tdx_measurement' },
      { alg: 'ed25519', privateKeyPem }
    );
    expect(
      verifyTeeAttestation({
        quote: badMrtd,
        policy,
        expectedNonce: 'nonce_fictional_abc',
        nowMs: NOW_MS,
      }).reasonCode
    ).toBe('UNTRUSTED_TDX_MEASUREMENT');
  });

  it('routes sensitive workloads into attested TEE and strictly fails closed on invalid attestation (never plaintext fallback)', async () => {
    const env = { FERNI_VAULT_OPENPCC_TEE: 'on' };
    const { policy, privateKeyPem } = createTestKeyMaterial();
    const plaintextFallbackSpy = vi.fn(async () => 'plaintext-gpu-result');

    const transport = createLocalAttestedTransport({
      tdxMrtd: TRUSTED_MRTD,
      h100Measurement: TRUSTED_H100,
      keyId: 'ed25519-k1',
      signer: { alg: 'ed25519', privateKeyPem },
      now: () => NOW_MS,
      executor: async ({ workloadClass }) => ({
        sealed: true,
        workloadClass,
        ownerNote: 'PRIVATE_HEALTH_DIAGNOSIS_8821 BANK_ACCOUNT_9901 Sam Rivera',
      }),
    });
    const client = new OpenPccClient({ transport, policy, now: () => NOW_MS });

    const sensitiveClasses: readonly SensitiveWorkloadClass[] = [
      'ontology_consolidation',
      'nightly_dreaming',
      'health',
      'money',
      'private_sensitive',
    ];
    for (const workloadClass of sensitiveClasses) {
      expect(isSensitiveVaultWorkload(workloadClass)).toBe(true);
      const res = await routeVaultWorkload({
        workloadClass,
        payloadDigest: `sha256_fictional_${workloadClass}`,
        openPccClient: client,
        standardHandler: plaintextFallbackSpy,
        env,
      });
      expect(res.ok, workloadClass).toBe(true);
      expect(res.routedToTee, workloadClass).toBe(true);
      expect(res.receipt?.provider, workloadClass).toBe(EXPECTED_TEE_PROVIDER);
    }
    expect(plaintextFallbackSpy).not.toHaveBeenCalled();

    // Standard non-sensitive workload runs on standard handler
    expect(isSensitiveVaultWorkload('standard')).toBe(false);
    const std = await routeVaultWorkload({
      workloadClass: 'standard',
      payloadDigest: 'sha256_standard_weather',
      openPccClient: client,
      standardHandler: plaintextFallbackSpy,
      env,
    });
    expect(std.ok).toBe(true);
    expect(std.routedToTee).toBe(false);
    expect(plaintextFallbackSpy).toHaveBeenCalledTimes(1);

    // Tampered attestation quote MUST fail closed and NEVER call plaintext fallback
    plaintextFallbackSpy.mockClear();
    const tamperedTransport: OpenPccTransport = {
      async requestQuote(input) {
        const signed = signAttestationQuote(
          {
            quoteId: 'quote_tampered_99',
            provider: EXPECTED_TEE_PROVIDER,
            tdxMrtd: TRUSTED_MRTD,
            h100Measurement: TRUSTED_H100,
            nonce: input.nonce,
            workloadHash: input.workloadHash,
            issuedAtMs: NOW_MS,
            expiresAtMs: NOW_MS + 60_000,
            keyId: 'ed25519-k1',
            signatureAlg: 'ed25519',
          },
          { alg: 'ed25519', privateKeyPem }
        );
        return { ...signed, signatureHex: `${signed.signatureHex.slice(0, -4)}dead` };
      },
      async executeAttested<T>(): Promise<T> {
        throw new Error('executeAttested must never run after invalid attestation');
      },
    };
    const badClient = new OpenPccClient({
      transport: tamperedTransport,
      policy,
      now: () => NOW_MS,
    });
    const refused = await routeVaultWorkload({
      workloadClass: 'money',
      payloadDigest: 'sha256_money_sam',
      openPccClient: badClient,
      standardHandler: plaintextFallbackSpy,
      env,
    });
    expect(refused.ok).toBe(false);
    expect(refused.routedToTee).toBe(false);
    expect(refused.decision).toBe('deny_fail_closed');
    expect(refused.reasonCode).toBe('INVALID_SIGNATURE');
    expect(refused.fallbackBlocked).toBe(true);
    expect(plaintextFallbackSpy).not.toHaveBeenCalled();

    // Missing TEE client also fails closed without plaintext fallback
    const missingClient = await routeVaultWorkload({
      workloadClass: 'nightly_dreaming',
      payloadDigest: 'sha256_dream_sam',
      standardHandler: plaintextFallbackSpy,
      env,
    });
    expect(missingClient.ok).toBe(false);
    expect(missingClient.reasonCode).toBe('TEE_CLIENT_UNAVAILABLE');
    expect(missingClient.fallbackBlocked).toBe(true);
    expect(plaintextFallbackSpy).not.toHaveBeenCalled();

    // Logger-spy proof: >= 1 log hit per logger module AND zero PII in logs
    for (const mod of ['tee-attestation-verifier', 'openpcc-client', 'ferni-vault-router']) {
      expect(capturedLogs.filter((l) => l.module === mod).length, mod).toBeGreaterThanOrEqual(1);
    }
    const serialized = JSON.stringify(capturedLogs);
    for (const sentinel of PII_SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }
  });
});
