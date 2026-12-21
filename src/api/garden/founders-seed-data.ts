/**
 * Founders Journey Emulator Seeding & Admin Handler
 *
 * Provides idempotent Firestore seeding for dev/emulator environments and
 * the `POST /api/garden/admin/seed` route handler.
 *
 * @module api/garden/founders-seed-data
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { Timestamp } from 'firebase-admin/firestore';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { sendError, sendJSON } from '../helpers.js';
import {
  MOCK_FOUNDER_STATS,
  MOCK_FOUNDERS,
  MOCK_MILESTONES,
  MOCK_STORIES,
} from './founders-mock-data.js';
import { gardenLog, getGardenFirestore } from './garden-db.js';

/**
 * Seed initial founders data to Firestore.
 * Idempotent - will not overwrite existing data.
 */
export async function seedFoundersData(): Promise<{
  seeded: { founders: number; stories: number; milestones: number; stats: boolean };
  skipped: boolean;
}> {
  const db = getGardenFirestore();
  if (!db) {
    return { seeded: { founders: 0, stories: 0, milestones: 0, stats: false }, skipped: true };
  }

  const result = { founders: 0, stories: 0, milestones: 0, stats: false };

  try {
    const statsDoc = await db.collection('founder_stats').doc('current').get();
    if (!statsDoc.exists) {
      await db
        .collection('founder_stats')
        .doc('current')
        .set(
          cleanForFirestore({
            totalFounders: MOCK_FOUNDER_STATS.totalFounders,
            thisMonthFounders: MOCK_FOUNDER_STATS.thisMonthFounders,
            conversationsSupported: MOCK_FOUNDER_STATS.conversationsSupported,
            conversationsThisMonth: MOCK_FOUNDER_STATS.conversationsThisMonth,
            featuresUnlocked: MOCK_FOUNDER_STATS.featuresUnlocked,
            monthlyRecurring: MOCK_FOUNDER_STATS.monthlyRecurring,
            lastUpdated: Timestamp.fromDate(new Date()),
          })
        );
      result.stats = true;
      gardenLog.info('Seeded founder_stats');
    }

    const foundersSnap = await db.collection('founders').limit(1).get();
    if (foundersSnap.empty) {
      const batch = db.batch();
      for (const founder of MOCK_FOUNDERS) {
        batch.set(
          db.collection('founders').doc(founder.id),
          cleanForFirestore({
            ...founder,
            joinedAt: Timestamp.fromDate(new Date(founder.joinedAt)),
            createdAt: Timestamp.fromDate(new Date()),
          })
        );
        result.founders++;
      }
      await batch.commit();
      gardenLog.info({ count: result.founders }, 'Seeded founders');
    }

    const storiesSnap = await db.collection('founder_stories').limit(1).get();
    if (storiesSnap.empty) {
      const batch = db.batch();
      for (const story of MOCK_STORIES) {
        batch.set(
          db.collection('founder_stories').doc(story.id),
          cleanForFirestore({
            ...story,
            approved: true,
            createdAt: Timestamp.fromDate(new Date()),
          })
        );
        result.stories++;
      }
      await batch.commit();
      gardenLog.info({ count: result.stories }, 'Seeded founder_stories');
    }

    const milestonesSnap = await db.collection('community_milestones').limit(1).get();
    if (milestonesSnap.empty) {
      const batch = db.batch();
      for (const milestone of MOCK_MILESTONES) {
        batch.set(
          db.collection('community_milestones').doc(milestone.id),
          cleanForFirestore({
            ...milestone,
            reachedAt: milestone.reachedAt
              ? Timestamp.fromDate(new Date(milestone.reachedAt))
              : null,
            createdAt: Timestamp.fromDate(new Date()),
          })
        );
        result.milestones++;
      }
      await batch.commit();
      gardenLog.info({ count: result.milestones }, 'Seeded community_milestones');
    }

    return { seeded: result, skipped: false };
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to seed founders data');
    return { seeded: result, skipped: true };
  }
}

/**
 * The seed data is made up (MOCK_FOUNDERS, MOCK_STORIES), and without the
 * emulator getGardenFirestore() reaches the real project even on a laptop, so only a
 * non-production process pointed at the emulator may seed.
 */
function canSeedFounders(): boolean {
  return (
    !!process.env.FIRESTORE_EMULATOR_HOST &&
    process.env.NODE_ENV !== 'production' &&
    !process.env.K_SERVICE
  );
}

/**
 * Admin endpoint to seed founders data
 * POST /api/garden/admin/seed
 */
export async function handleSeedFoundersData(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const adminKey = req.headers['x-admin-key'] as string | undefined;
  const configuredAdminKey = process.env.ADMIN_KEY;
  const isDev = process.env.NODE_ENV === 'development';

  const isAdmin =
    (configuredAdminKey && adminKey === configuredAdminKey) || (isDev && adminKey === 'dev-mode');

  if (!isAdmin) {
    sendError(res, 'Unauthorized', 401);
    return;
  }

  if (!canSeedFounders()) {
    gardenLog.warn('Refused to seed made-up founders outside the Firestore emulator');
    sendError(res, 'Seeding only runs against the Firestore emulator', 403);
    return;
  }

  const result = await seedFoundersData();
  sendJSON(res, {
    success: !result.skipped,
    ...result,
    message: result.skipped
      ? 'Seeding skipped (no database or already seeded)'
      : 'Founders data seeded successfully',
  });
}
