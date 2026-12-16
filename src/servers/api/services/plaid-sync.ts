/**
 * Plaid cursor-based `/transactions/sync` client and webhook verification helpers.
 *
 * Uses incremental cursor sync instead of full-window `/transactions/get` so
 * passive updates and webhooks stay fast, idempotent, and delta-only.
 *
 * @module servers/api/services/plaid-sync
 */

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

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const JWT_THREE_PART = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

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

export function verifyPlaidWebhookEnvelope(
  plaidVerificationHeader: string | undefined,
  body: Record<string, unknown>
): PlaidWebhookAssessment {
  if (!plaidVerificationHeader || !JWT_THREE_PART.test(plaidVerificationHeader.trim())) {
    return { accepted: false, reason: 'missing_or_malformed_plaid_verification_jwt' };
  }
  const webhookType = typeof body.webhook_type === 'string' ? body.webhook_type : '';
  const webhookCode = typeof body.webhook_code === 'string' ? body.webhook_code : '';
  const itemId = typeof body.item_id === 'string' ? body.item_id : '';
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
