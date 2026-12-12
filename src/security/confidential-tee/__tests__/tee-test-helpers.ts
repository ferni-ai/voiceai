import { createHmac, sign } from 'node:crypto';
import type { TeeAttestationQuote } from '../attestation-verifier.js';
import type { OpenPccTransport, SensitiveWorkloadClass } from '../openpcc-client.js';

export const EXPECTED_TEE_PROVIDER = 'gcp-a3-tdx-h100';

type UnsignedQuote = Omit<TeeAttestationQuote, 'signatureHex'>;

export type TeeQuoteSigner =
  | { readonly alg: 'ed25519'; readonly privateKeyPem: string }
  | { readonly alg: 'hmac-sha256'; readonly secret: string };

function canonicalPayload(quote: UnsignedQuote): string {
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

export function signAttestationQuote(
  quote: UnsignedQuote,
  signer: TeeQuoteSigner
): TeeAttestationQuote {
  const payload = Buffer.from(canonicalPayload(quote), 'utf8');
  if (signer.alg === 'ed25519') {
    const signatureHex = sign(null, payload, signer.privateKeyPem).toString('hex');
    return { ...quote, signatureAlg: 'ed25519', signatureHex };
  }
  const signatureHex = createHmac('sha256', signer.secret).update(payload).digest('hex');
  return { ...quote, signatureAlg: 'hmac-sha256', signatureHex };
}

export function createLocalAttestedTransport(options: {
  readonly tdxMrtd: string;
  readonly h100Measurement: string;
  readonly keyId: string;
  readonly signer: TeeQuoteSigner;
  readonly now?: () => number;
  readonly quoteTtlMs?: number;
  readonly executor: (input: {
    readonly workloadClass: SensitiveWorkloadClass;
    readonly sealedPayloadDigest: string;
  }) => Promise<unknown>;
}): OpenPccTransport {
  const now = options.now ?? (() => Date.now());
  const ttlMs = options.quoteTtlMs ?? 60_000;
  let seq = 0;

  return {
    async requestQuote(input) {
      seq += 1;
      const issuedAtMs = now();
      return signAttestationQuote(
        {
          quoteId: `qte_a3_${seq}`,
          provider: EXPECTED_TEE_PROVIDER,
          tdxMrtd: options.tdxMrtd,
          h100Measurement: options.h100Measurement,
          nonce: input.nonce,
          workloadHash: input.workloadHash,
          issuedAtMs,
          expiresAtMs: issuedAtMs + ttlMs,
          keyId: options.keyId,
          signatureAlg: options.signer.alg,
        },
        options.signer
      );
    },
    async executeAttested<T>(input: {
      readonly workloadClass: SensitiveWorkloadClass;
      readonly sealedPayloadDigest: string;
    }): Promise<T> {
      const result = await options.executor({
        workloadClass: input.workloadClass,
        sealedPayloadDigest: input.sealedPayloadDigest,
      });
      return result as T;
    },
  };
}
