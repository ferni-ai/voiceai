/**
 * OpenPcc Confidential GPU TEE Client ("Ferni Vault").
 *
 * Performs pre-flight cryptographic attestation against a GCP A3 Confidential
 * VM (Intel TDX + NVIDIA H100 Confidential Computing) before dispatching any
 * sensitive workload envelope. Never logs payload contents or PII.
 *
 * @module security/confidential-tee/openpcc-client
 */

import { createHash, randomBytes } from 'node:crypto';
import { createLogger } from '../../utils/safe-logger.js';
import {
  verifyTeeAttestation,
  type TeeAttestationQuote,
  type TeeAttestationReasonCode,
  type TeeAttestationReceipt,
  type TeeTrustPolicy,
} from './attestation-verifier.js';

const log = createLogger({ module: 'openpcc-client' });

export type SensitiveWorkloadClass =
  | 'ontology_consolidation'
  | 'nightly_dreaming'
  | 'health'
  | 'money'
  | 'private_sensitive'
  | 'standard';

export interface OpenPccTransport {
  requestQuote(input: {
    readonly nonce: string;
    readonly workloadHash: string;
    readonly workloadClass: SensitiveWorkloadClass;
  }): Promise<TeeAttestationQuote>;
  executeAttested<T>(input: {
    readonly nonce: string;
    readonly workloadHash: string;
    readonly workloadClass: SensitiveWorkloadClass;
    readonly sealedPayloadDigest: string;
  }): Promise<T>;
}

interface OpenPccClientOptions {
  readonly transport: OpenPccTransport;
  readonly policy: TeeTrustPolicy;
  readonly now?: () => number;
  readonly nonceGenerator?: () => string;
}

interface OpenPccExecutionResult<T> {
  readonly ok: boolean;
  readonly reasonCode: TeeAttestationReasonCode | 'TEE_TRANSPORT_ERROR';
  readonly receipt?: TeeAttestationReceipt;
  readonly value?: T;
}

function hashWorkload(workloadClass: SensitiveWorkloadClass, payloadDigest: string): string {
  return createHash('sha256').update(`${workloadClass}:${payloadDigest}`).digest('hex');
}

export class OpenPccClient {
  private readonly transport: OpenPccTransport;
  private readonly policy: TeeTrustPolicy;
  private readonly now: () => number;
  private readonly nonceGenerator: () => string;

  constructor(options: OpenPccClientOptions) {
    this.transport = options.transport;
    this.policy = options.policy;
    this.now = options.now ?? (() => Date.now());
    this.nonceGenerator = options.nonceGenerator ?? (() => randomBytes(16).toString('hex'));
  }

  async execute<T>(input: {
    readonly workloadClass: SensitiveWorkloadClass;
    readonly payloadDigest: string;
  }): Promise<OpenPccExecutionResult<T>> {
    const nonce = this.nonceGenerator();
    const workloadHash = hashWorkload(input.workloadClass, input.payloadDigest);
    const nowMs = this.now();

    let quote: TeeAttestationQuote;
    try {
      quote = await this.transport.requestQuote({
        nonce,
        workloadHash,
        workloadClass: input.workloadClass,
      });
    } catch {
      log.warn(
        {
          workloadClass: input.workloadClass,
          decision: 'deny_fail_closed',
          reasonCode: 'TEE_TRANSPORT_ERROR',
        },
        'OpenPcc quote retrieval failed closed'
      );
      return { ok: false, reasonCode: 'TEE_TRANSPORT_ERROR' };
    }

    const verification = verifyTeeAttestation({
      quote,
      policy: this.policy,
      expectedNonce: nonce,
      expectedWorkloadHash: workloadHash,
      nowMs,
    });

    if (!verification.valid || !verification.receipt) {
      log.warn(
        {
          workloadClass: input.workloadClass,
          quoteId: quote.quoteId || 'missing',
          decision: 'deny_fail_closed',
          reasonCode: verification.reasonCode,
        },
        'OpenPcc refused workload due to invalid TEE attestation'
      );
      return { ok: false, reasonCode: verification.reasonCode };
    }

    try {
      const value = await this.transport.executeAttested<T>({
        nonce,
        workloadHash,
        workloadClass: input.workloadClass,
        sealedPayloadDigest: input.payloadDigest,
      });
      log.info(
        {
          workloadClass: input.workloadClass,
          quoteId: verification.receipt.quoteId,
          verifyLatencyMs: verification.verifyLatencyMs,
          decision: 'executed_in_tee',
          reasonCode: 'ATTESTATION_VERIFIED',
        },
        'OpenPcc executed sensitive workload in attested TEE'
      );
      return {
        ok: true,
        reasonCode: 'ATTESTATION_VERIFIED',
        receipt: verification.receipt,
        value,
      };
    } catch {
      log.warn(
        {
          workloadClass: input.workloadClass,
          quoteId: verification.receipt.quoteId,
          decision: 'deny_fail_closed',
          reasonCode: 'TEE_TRANSPORT_ERROR',
        },
        'OpenPcc attested execution failed closed'
      );
      return { ok: false, reasonCode: 'TEE_TRANSPORT_ERROR' };
    }
  }
}
