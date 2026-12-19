/**
 * "Ferni Vault" Confidential GPU TEE Router.
 *
 * Routes sensitive ontology consolidation, Nightly Dreaming, and
 * health/money/private_sensitive System-2 workloads to GCP A3 Confidential VMs
 * (Intel TDX + NVIDIA H100 Confidential Computing) when FERNI_VAULT_OPENPCC_TEE=on.
 *
 * CRITICAL INVARIANT: Strict fail-closed refusal on tampered, invalid, expired,
 * or unavailable TEE attestation — NEVER falls back to unattested plaintext GPU.
 *
 * @module security/confidential-tee/vault-router
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { TeeAttestationReasonCode, TeeAttestationReceipt } from './attestation-verifier.js';
import type { OpenPccClient, SensitiveWorkloadClass } from './openpcc-client.js';

const log = createLogger({ module: 'ferni-vault-router' });

const SENSITIVE_WORKLOAD_CLASSES: ReadonlySet<SensitiveWorkloadClass> = new Set([
  'ontology_consolidation',
  'nightly_dreaming',
  'health',
  'money',
  'private_sensitive',
]);

type VaultRouteDecision =
  'flag_off_passthrough' | 'standard_non_sensitive' | 'executed_in_tee' | 'deny_fail_closed';

type VaultRouteReasonCode =
  | 'FLAG_OFF_PASSTHROUGH'
  | 'STANDARD_WORKLOAD_ALLOWED'
  | 'TEE_CLIENT_UNAVAILABLE'
  | 'TEE_TRANSPORT_ERROR'
  | TeeAttestationReasonCode;

interface VaultRouteRequest<T> {
  readonly workloadClass: SensitiveWorkloadClass;
  readonly payloadDigest: string;
  readonly openPccClient?: OpenPccClient;
  readonly standardHandler: () => Promise<T>;
  readonly env?: Env;
}

interface VaultRouteResult<T> {
  readonly ok: boolean;
  readonly routedToTee: boolean;
  readonly decision: VaultRouteDecision;
  readonly reasonCode: VaultRouteReasonCode;
  readonly fallbackBlocked: boolean;
  readonly receipt?: TeeAttestationReceipt;
  readonly value?: T;
}

export function isFerniVaultTeeEnabled(env?: Env): boolean {
  return flagOn('FERNI_VAULT_OPENPCC_TEE', env);
}

export function isSensitiveVaultWorkload(workloadClass: SensitiveWorkloadClass): boolean {
  return SENSITIVE_WORKLOAD_CLASSES.has(workloadClass);
}

/**
 * Routes a workload according to FERNI_VAULT_OPENPCC_TEE policy.
 *
 * - Flag OFF: invokes standardHandler (byte-identical legacy parity).
 * - Flag ON + non-sensitive ('standard'): invokes standardHandler.
 * - Flag ON + sensitive: MUST execute inside an attested OpenPcc TEE; any
 *   missing client or failed attestation refuses fail-closed and NEVER invokes
 *   standardHandler.
 */
export async function routeVaultWorkload<T>(
  request: VaultRouteRequest<T>
): Promise<VaultRouteResult<T>> {
  if (!isFerniVaultTeeEnabled(request.env)) {
    const value = await request.standardHandler();
    return {
      ok: true,
      routedToTee: false,
      decision: 'flag_off_passthrough',
      reasonCode: 'FLAG_OFF_PASSTHROUGH',
      fallbackBlocked: false,
      value,
    };
  }

  if (!isSensitiveVaultWorkload(request.workloadClass)) {
    const value = await request.standardHandler();
    log.info(
      {
        workloadClass: request.workloadClass,
        decision: 'standard_non_sensitive',
        routedToTee: false,
      },
      'Ferni Vault allowed standard non-sensitive workload'
    );
    return {
      ok: true,
      routedToTee: false,
      decision: 'standard_non_sensitive',
      reasonCode: 'STANDARD_WORKLOAD_ALLOWED',
      fallbackBlocked: false,
      value,
    };
  }

  if (!request.openPccClient) {
    log.warn(
      {
        workloadClass: request.workloadClass,
        decision: 'deny_fail_closed',
        reasonCode: 'TEE_CLIENT_UNAVAILABLE',
        fallbackBlocked: true,
      },
      'Ferni Vault failed closed: no OpenPcc TEE client configured'
    );
    return {
      ok: false,
      routedToTee: false,
      decision: 'deny_fail_closed',
      reasonCode: 'TEE_CLIENT_UNAVAILABLE',
      fallbackBlocked: true,
    };
  }

  const teeResult = await request.openPccClient.execute<T>({
    workloadClass: request.workloadClass,
    payloadDigest: request.payloadDigest,
  });

  if (!teeResult.ok || !teeResult.receipt) {
    log.warn(
      {
        workloadClass: request.workloadClass,
        decision: 'deny_fail_closed',
        reasonCode: teeResult.reasonCode,
        fallbackBlocked: true,
      },
      'Ferni Vault failed closed on TEE attestation refusal; plaintext fallback blocked'
    );
    return {
      ok: false,
      routedToTee: false,
      decision: 'deny_fail_closed',
      reasonCode: teeResult.reasonCode,
      fallbackBlocked: true,
    };
  }

  log.info(
    {
      workloadClass: request.workloadClass,
      quoteId: teeResult.receipt.quoteId,
      decision: 'executed_in_tee',
      routedToTee: true,
      fallbackBlocked: false,
    },
    'Ferni Vault routed sensitive workload to attested TEE'
  );
  return {
    ok: true,
    routedToTee: true,
    decision: 'executed_in_tee',
    reasonCode: 'ATTESTATION_VERIFIED',
    fallbackBlocked: false,
    receipt: teeResult.receipt,
    value: teeResult.value,
  };
}
