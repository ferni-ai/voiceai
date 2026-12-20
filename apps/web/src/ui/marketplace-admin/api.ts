/**
 * Admin API requests for Marketplace Admin Review Queue UI.
 *
 * @module ui/marketplace-admin/api
 */

import { getApiHeadersAsync } from '../../utils/api-helpers.js';
import type { AdminSession, AdminStats, PendingReview, QueueItem } from './types.js';

export interface AdminLoadResult {
  queue?: QueueItem[];
  pendingReviews?: PendingReview[];
  stats?: AdminStats;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

async function buildAdminHeaders(
  session: AdminSession,
  extra?: Record<string, string>
): Promise<Record<string, string>> {
  const authHeaders = await getApiHeadersAsync(extra);
  return {
    ...authHeaders,
    'x-admin-id': session.id,
    'x-admin-name': session.name,
  };
}

export async function fetchAdminData(session: AdminSession): Promise<AdminLoadResult> {
  const headers = await buildAdminHeaders(session);

  const [queueRes, reviewsRes, statsRes] = await Promise.all([
    fetch('/api/admin/marketplace/queue', { headers }),
    fetch('/api/admin/marketplace/reviews/pending', { headers }),
    fetch('/api/admin/marketplace/stats', { headers }),
  ]);

  const result: AdminLoadResult = {};

  if (queueRes.ok) {
    const data = (await queueRes.json()) as { queue?: QueueItem[] };
    result.queue = data.queue ?? [];
  }

  if (reviewsRes.ok) {
    const data = (await reviewsRes.json()) as { reviews?: PendingReview[] };
    result.pendingReviews = data.reviews ?? [];
  }

  if (statsRes.ok) {
    const data = (await statsRes.json()) as { stats?: AdminStats };
    if (data.stats) result.stats = data.stats;
  }

  return result;
}

export async function approveMarketplaceItem(
  session: AdminSession,
  itemId: string
): Promise<ActionResult> {
  const headers = await buildAdminHeaders(session, { 'Content-Type': 'application/json' });
  const response = await fetch(`/api/admin/marketplace/item/${itemId}/approve`, {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });

  if (response.ok) return { ok: true };
  const data = (await response.json()) as { error?: string };
  return { ok: false, error: data.error };
}

export async function rejectMarketplaceItem(
  session: AdminSession,
  itemId: string,
  reason: string
): Promise<ActionResult> {
  const headers = await buildAdminHeaders(session, { 'Content-Type': 'application/json' });
  const response = await fetch(`/api/admin/marketplace/item/${itemId}/reject`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ reason }),
  });

  if (response.ok) return { ok: true };
  const data = (await response.json()) as { error?: string };
  return { ok: false, error: data.error };
}

export async function moderateMarketplaceReview(
  session: AdminSession,
  reviewId: string,
  decision: 'approved' | 'rejected'
): Promise<ActionResult> {
  const headers = await buildAdminHeaders(session, { 'Content-Type': 'application/json' });
  const response = await fetch(`/api/admin/marketplace/reviews/${reviewId}/moderate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ decision }),
  });

  if (response.ok) return { ok: true };
  const data = (await response.json()) as { error?: string };
  return { ok: false, error: data.error };
}
