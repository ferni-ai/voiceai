/**
 * Plaid cursor-based `/transactions/sync` client and cryptographic webhook verification.
 *
 * Implements Plaid's documented JWT verification:
 * - ES256 JWS signature verified against Plaid's `/webhook_verification_key/get` JWK by `kid`
 * - `iat` freshness check (max 5 minutes old)
 * - constant-time SHA-256 comparison of `request_body_sha256` against raw request bytes
 *
 * @module servers/api/services/plaid-sync
 */

import {
  createHash,
  createPublicKey,
  timingSafeEqual,
  verify as cryptoVerify,
  type JsonWebKey,
} from 'node:crypto';

interface PlaidSyncTransaction {
  readonly transaction_id: string;
  readonly account_id: string;
  readonly amount: number;
  readonly date: string;
  readonly name: string;
  readonly merchant_name?: string | null;
  readonly pending?: boolean;
}

export interface PlaidSyncPageResult {
  readonly ok: boolean;
  readonly added: readonly PlaidSyncTransaction[];
  readonly modified: readonly PlaidSyncTransaction[];
  readonly removedIds: readonly string[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
  readonly error?: string;
}

export interface PlaidWebhookAssessment {
  readonly accepted: boolean;
  readonly reason?: string;
  readonly webhookType?: string;
  readonly webhookCode?: string;
  readonly itemId?: string;
  readonly action?: 'trigger_sync' | 'mark_reauth_required' | 'ignore';
}

export interface PlaidVerificationJwk extends JsonWebKey {
  readonly kty: 'EC';
  readonly crv: 'P-256';
  readonly x: string;
  readonly y: string;
  readonly expired_at?: number | null;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const MAX_JWT_AGE_SECONDS = 300;
const MAX_CLOCK_SKEW_SECONDS = 60;
const jwkCache = new Map<string, PlaidVerificationJwk>();

export async function syncPlaidTransactionsPage(params: {
  readonly baseUrl: string;
  readonly clientId: string;
  readonly secret: string;
  readonly accessToken: string;
  readonly cursor?: string | null;
  readonly count?: number;
  readonly fetchImpl?: FetchLike;
}): Promise<PlaidSyncPageResult> {
  const fetchImpl = params.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(`${params.baseUrl}/transactions/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: params.clientId,
        secret: params.secret,
        access_token: params.accessToken,
        ...(params.cursor ? { cursor: params.cursor } : {}),
        count: Math.min(Math.max(params.count ?? 100, 1), 500),
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        added: [],
        modified: [],
        removedIds: [],
        nextCursor: params.cursor ?? null,
        hasMore: false,
        error: `plaid_http_${res.status}`,
      };
    }
    const data = (await res.json()) as {
      added?: PlaidSyncTransaction[];
      modified?: PlaidSyncTransaction[];
      removed?: Array<{ transaction_id?: string }>;
      next_cursor?: string;
      has_more?: boolean;
    };
    return {
      ok: true,
      added: Array.isArray(data.added) ? data.added : [],
      modified: Array.isArray(data.modified) ? data.modified : [],
      removedIds: Array.isArray(data.removed)
        ? data.removed.map((r) => r.transaction_id).filter((id): id is string => Boolean(id))
        : [],
      nextCursor: typeof data.next_cursor === 'string' ? data.next_cursor : (params.cursor ?? null),
      hasMore: Boolean(data.has_more),
    };
  } catch (err) {
    return {
      ok: false,
      added: [],
      modified: [],
      removedIds: [],
      nextCursor: params.cursor ?? null,
      hasMore: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function fetchPlaidVerificationKey(
  kid: string,
  config: { readonly baseUrl: string; readonly clientId: string; readonly secret: string },
  fetchImpl: FetchLike
): Promise<PlaidVerificationJwk | null> {
  const cached = jwkCache.get(kid);
  if (cached) return cached;
  try {
    const res = await fetchImpl(`${config.baseUrl}/webhook_verification_key/get`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: config.clientId, secret: config.secret, key_id: kid }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { key?: PlaidVerificationJwk };
    if (!data.key || data.key.kty !== 'EC' || data.key.crv !== 'P-256') return null;
    jwkCache.set(kid, data.key);
    return data.key;
  } catch {
    return null;
  }
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.toLowerCase(), 'utf8');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Cryptographically verifies a Plaid webhook per Plaid's documented ES256 JWK +
 * SHA-256 raw-body hash + 5-minute `iat` freshness protocol.
 */
export async function verifyPlaidWebhook(params: {
  readonly plaidVerificationHeader: string | undefined;
  readonly rawBody: string;
  readonly body: Record<string, unknown>;
  readonly nowSec?: number;
  readonly resolveKey?: (kid: string) => Promise<PlaidVerificationJwk | null>;
  readonly plaidConfig?: {
    readonly baseUrl: string;
    readonly clientId: string;
    readonly secret: string;
  };
  readonly fetchImpl?: FetchLike;
}): Promise<PlaidWebhookAssessment> {
  const token = params.plaidVerificationHeader?.trim() ?? '';
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { accepted: false, reason: 'missing_or_malformed_plaid_verification_jwt' };
  }
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  const header = decodeBase64UrlJson(headerB64);
  if (!header || header.alg !== 'ES256' || typeof header.kid !== 'string' || !header.kid) {
    return { accepted: false, reason: 'unsupported_plaid_jwt_header' };
  }

  const jwk = params.resolveKey
    ? await params.resolveKey(header.kid)
    : params.plaidConfig
      ? await fetchPlaidVerificationKey(header.kid, params.plaidConfig, params.fetchImpl ?? fetch)
      : null;
  if (!jwk) {
    return { accepted: false, reason: 'plaid_verification_key_unavailable' };
  }

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof jwk.expired_at === 'number' && jwk.expired_at <= nowSec) {
    return { accepted: false, reason: 'plaid_verification_key_expired' };
  }

  let sigOk: boolean;
  try {
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    sigOk = cryptoVerify(
      'sha256',
      Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(sigB64, 'base64url')
    );
  } catch {
    sigOk = false;
  }
  if (!sigOk) {
    return { accepted: false, reason: 'invalid_plaid_signature' };
  }

  const payload = decodeBase64UrlJson(payloadB64);
  if (!payload || typeof payload.iat !== 'number' || !Number.isFinite(payload.iat)) {
    return { accepted: false, reason: 'invalid_plaid_jwt_payload' };
  }
  const ageSec = nowSec - payload.iat;
  if (ageSec > MAX_JWT_AGE_SECONDS || ageSec < -MAX_CLOCK_SKEW_SECONDS) {
    return { accepted: false, reason: 'stale_plaid_webhook_jwt' };
  }

  const claimedHash =
    typeof payload.request_body_sha256 === 'string' ? payload.request_body_sha256 : '';
  const actualHash = createHash('sha256').update(params.rawBody, 'utf8').digest('hex');
  if (!claimedHash || !timingSafeHexEqual(claimedHash, actualHash)) {
    return { accepted: false, reason: 'plaid_body_hash_mismatch' };
  }

  const webhookType = typeof params.body.webhook_type === 'string' ? params.body.webhook_type : '';
  const webhookCode = typeof params.body.webhook_code === 'string' ? params.body.webhook_code : '';
  const itemId = typeof params.body.item_id === 'string' ? params.body.item_id : '';
  if (!webhookType || !webhookCode || !itemId) {
    return { accepted: false, reason: 'missing_webhook_fields' };
  }
  if (
    webhookType === 'TRANSACTIONS' &&
    (webhookCode === 'SYNC_UPDATES_AVAILABLE' ||
      webhookCode === 'DEFAULT_UPDATE' ||
      webhookCode === 'INITIAL_UPDATE' ||
      webhookCode === 'HISTORICAL_UPDATE')
  ) {
    return { accepted: true, webhookType, webhookCode, itemId, action: 'trigger_sync' };
  }
  if (webhookType === 'ITEM' && (webhookCode === 'ERROR' || webhookCode === 'PENDING_EXPIRATION')) {
    return { accepted: true, webhookType, webhookCode, itemId, action: 'mark_reauth_required' };
  }
  return { accepted: true, webhookType, webhookCode, itemId, action: 'ignore' };
}
