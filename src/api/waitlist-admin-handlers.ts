/**
 * Admin endpoints for listing, summarizing, and exporting waitlist signups.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { createLogger } from '../utils/safe-logger.js';

const log = createLogger({ module: 'waitlist-routes' });

export type WaitlistSource = 'landing' | 'marketplace' | 'developer' | 'feature' | 'newsletter';

export const VALID_WAITLIST_SOURCES: WaitlistSource[] = [
  'landing',
  'marketplace',
  'developer',
  'feature',
  'newsletter',
];

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

export async function handleAdminList(
  req: IncomingMessage,
  res: ServerResponse,
  ensureFirebaseInitialized: () => void
): Promise<boolean> {
  try {
    ensureFirebaseInitialized();
    const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();

    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const limit = Math.min(parseInt(url.searchParams.get('limit') || '50', 10), 250);
    const offset = parseInt(url.searchParams.get('offset') || '0', 10);
    const source = url.searchParams.get('source');

    let query = db.collection('waitlist').orderBy('timestamp', 'desc');
    if (source && VALID_WAITLIST_SOURCES.includes(source as WaitlistSource)) {
      query = query.where('source', '==', source);
    }

    const snapshot = await query.limit(limit).offset(offset).get();
    const entries = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        email: data.email,
        phone: data.phone || null,
        status: data.status || 'pending',
        source: data.source,
        timestamp: data.timestamp?.toDate?.().toISOString() || data.timestamp,
        referrer: data.referrer,
        approvedAt: data.approvedAt?.toDate?.().toISOString() || null,
      };
    });

    const countQuery = source
      ? db.collection('waitlist').where('source', '==', source)
      : db.collection('waitlist');
    const countSnapshot = await countQuery.count().get();
    const total = countSnapshot.data().count;

    log.info('Admin fetched waitlist', { count: entries.length, total, source });
    sendJson(res, 200, {
      entries,
      total,
      limit,
      offset,
      hasMore: offset + entries.length < total,
    });
    return true;
  } catch (error) {
    log.error('Failed to fetch waitlist', { error });
    sendJson(res, 500, { error: 'Failed to fetch waitlist' });
    return true;
  }
}

export async function handleAdminStats(
  res: ServerResponse,
  ensureFirebaseInitialized: () => void
): Promise<boolean> {
  try {
    ensureFirebaseInitialized();
    const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();

    const countSnapshot = await db.collection('waitlist').count().get();
    const total = countSnapshot.data().count;

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const recentSnapshot = await db
      .collection('waitlist')
      .where('timestamp', '>=', sevenDaysAgo)
      .get();

    const byDay: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    recentSnapshot.docs.forEach((doc) => {
      const data = doc.data();
      const date = data.timestamp?.toDate?.();
      if (date) {
        const key = date.toISOString().split('T')[0];
        byDay[key] = (byDay[key] || 0) + 1;
      }
      const source = data.source || 'unknown';
      bySource[source] = (bySource[source] || 0) + 1;
    });

    const allSnapshot = await db.collection('waitlist').get();
    const allBySource: Record<string, number> = {};
    const byStatus: Record<string, number> = { pending: 0, approved: 0, rejected: 0 };
    let withPhone = 0;

    allSnapshot.docs.forEach((doc) => {
      const data = doc.data();
      const source = data.source || 'unknown';
      allBySource[source] = (allBySource[source] || 0) + 1;
      const status = data.status || 'pending';
      byStatus[status] = (byStatus[status] || 0) + 1;
      if (data.phone) withPhone++;
    });

    log.info('Admin fetched waitlist stats', { total, last7Days: recentSnapshot.size });
    sendJson(res, 200, {
      total,
      last7Days: recentSnapshot.size,
      byDay,
      bySource: allBySource,
      byStatus,
      withPhone,
    });
    return true;
  } catch (error) {
    log.error('Failed to fetch waitlist stats', { error });
    sendJson(res, 500, { error: 'Failed to fetch stats' });
    return true;
  }
}

export async function handleAdminExport(
  res: ServerResponse,
  ensureFirebaseInitialized: () => void
): Promise<boolean> {
  try {
    ensureFirebaseInitialized();
    const db = (await import('../utils/firebase-admin-app.js')).getAdminFirestore();
    const snapshot = await db.collection('waitlist').orderBy('timestamp', 'desc').get();

    const headers = ['email', 'phone', 'status', 'source', 'timestamp', 'approvedAt', 'referrer'];
    const rows = snapshot.docs.map((doc) => {
      const data = doc.data();
      return [
        data.email || '',
        data.phone || '',
        data.status || 'pending',
        data.source || '',
        data.timestamp?.toDate?.().toISOString() || '',
        data.approvedAt?.toDate?.().toISOString() || '',
        data.referrer || '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    const filename = `waitlist-${new Date().toISOString().split('T')[0]}.csv`;

    log.info('Admin exported waitlist', { count: snapshot.size });
    res.writeHead(200, {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    res.end(csv);
    return true;
  } catch (error) {
    log.error('Failed to export waitlist', { error });
    sendJson(res, 500, { error: 'Failed to export' });
    return true;
  }
}
