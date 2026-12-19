/**
 * Founders Journey Read Route Handlers
 *
 * Handles GET /api/garden/founder-stats, /founders-wall, /founder-stories,
 * and /milestones.
 *
 * @module api/garden/founders-handlers
 */

import type { ServerResponse } from 'http';
import { sendJSON } from '../helpers.js';
import {
  type FounderData,
  type FounderStatsData,
  type FounderStoryData,
  type MilestoneData,
  MOCK_FOUNDER_STATS,
  MOCK_FOUNDERS,
  MOCK_MILESTONES,
  MOCK_STORIES,
} from './founders-mock-data.js';
import { seedFoundersData } from './founders-seed-data.js';
import { gardenLog, getGardenFirestore } from './garden-db.js';

/** GET /api/garden/founder-stats */
export async function handleFounderStats(res: ServerResponse): Promise<void> {
  const isDev = process.env.NODE_ENV === 'development';

  try {
    const db = getGardenFirestore();
    if (!db) {
      if (isDev) {
        sendJSON(res, MOCK_FOUNDER_STATS);
      } else {
        sendJSON(res, { error: 'Service temporarily unavailable' }, 503);
      }
      return;
    }

    const statsDoc = await db.collection('founder_stats').doc('current').get();

    if (!statsDoc.exists) {
      if (isDev) {
        gardenLog.debug('No founder_stats document, seeding initial data');
        await seedFoundersData();
        sendJSON(res, MOCK_FOUNDER_STATS);
      } else {
        sendJSON(res, {
          totalFounders: 0,
          thisMonthFounders: 0,
          conversationsSupported: 0,
          conversationsThisMonth: 0,
          featuresUnlocked: [],
          monthlyRecurring: 0,
        });
      }
      return;
    }

    const data = statsDoc.data()!;
    const stats: FounderStatsData = {
      totalFounders: data.totalFounders ?? 0,
      thisMonthFounders: data.thisMonthFounders ?? 0,
      conversationsSupported: data.conversationsSupported ?? 0,
      conversationsThisMonth: data.conversationsThisMonth ?? 0,
      featuresUnlocked: data.featuresUnlocked ?? [],
      monthlyRecurring: data.monthlyRecurring ?? 0,
    };

    sendJSON(res, stats);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to get founder stats');
    if (isDev) {
      sendJSON(res, MOCK_FOUNDER_STATS);
    } else {
      sendJSON(res, { error: 'Failed to get founder stats' }, 500);
    }
  }
}

/** GET /api/garden/founders-wall */
export async function handleFoundersWall(res: ServerResponse): Promise<void> {
  const isDev = process.env.NODE_ENV === 'development';

  try {
    const db = getGardenFirestore();
    if (!db) {
      sendJSON(res, isDev ? MOCK_FOUNDERS : []);
      return;
    }

    const foundersSnap = await db.collection('founders').orderBy('joinedAt', 'asc').limit(50).get();

    if (foundersSnap.empty) {
      if (isDev) {
        gardenLog.debug('No founders in collection, seeding initial data');
        await seedFoundersData();
        sendJSON(res, MOCK_FOUNDERS);
      } else {
        sendJSON(res, []);
      }
      return;
    }

    const founders: FounderData[] = foundersSnap.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        displayName: data.displayName || null,
        initials: data.initials || data.displayName?.[0] || 'F',
        joinedAt: data.joinedAt?.toDate?.().toISOString?.() || data.joinedAt || '',
        tier: data.tier || 'seed',
        isEarlyBird: data.isEarlyBird || false,
        badge: data.badge,
      };
    });

    const tierOrder = { forest: 0, tree: 1, sprout: 2, seed: 3 };
    founders.sort((a, b) => (tierOrder[a.tier] ?? 4) - (tierOrder[b.tier] ?? 4));

    sendJSON(res, founders);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to get founders wall');
    if (isDev) {
      sendJSON(res, MOCK_FOUNDERS);
    } else {
      sendJSON(res, { error: 'Failed to get founders wall' }, 500);
    }
  }
}

/** GET /api/garden/founder-stories */
export async function handleFounderStories(res: ServerResponse): Promise<void> {
  const isDev = process.env.NODE_ENV === 'development';

  try {
    const db = getGardenFirestore();
    if (!db) {
      sendJSON(res, isDev ? MOCK_STORIES : []);
      return;
    }

    const storiesSnap = await db
      .collection('founder_stories')
      .where('approved', '==', true)
      .orderBy('createdAt', 'desc')
      .limit(10)
      .get();

    if (storiesSnap.empty) {
      if (isDev) {
        gardenLog.debug('No founder stories in collection, seeding initial data');
        await seedFoundersData();
        sendJSON(res, MOCK_STORIES);
      } else {
        sendJSON(res, []);
      }
      return;
    }

    const stories: FounderStoryData[] = storiesSnap.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        quote: data.quote || '',
        attribution: data.attribution || 'A founding member',
        memberSince: data.memberSince || '',
        theme: data.theme || 'gratitude',
      };
    });

    sendJSON(res, stories);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to get founder stories');
    if (isDev) {
      sendJSON(res, MOCK_STORIES);
    } else {
      sendJSON(res, { error: 'Failed to get founder stories' }, 500);
    }
  }
}

/** GET /api/garden/milestones */
export async function handleMilestones(res: ServerResponse): Promise<void> {
  const isDev = process.env.NODE_ENV === 'development';

  try {
    const db = getGardenFirestore();
    if (!db) {
      sendJSON(res, isDev ? MOCK_MILESTONES : []);
      return;
    }

    const milestonesSnap = await db
      .collection('community_milestones')
      .orderBy('target', 'asc')
      .get();

    if (milestonesSnap.empty) {
      if (isDev) {
        gardenLog.debug('No milestones in collection, seeding initial data');
        await seedFoundersData();
        sendJSON(res, MOCK_MILESTONES);
      } else {
        sendJSON(res, []);
      }
      return;
    }

    const milestones: MilestoneData[] = milestonesSnap.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        target: data.target || 0,
        current: data.current || 0,
        type: data.type || 'founders',
        title: data.title || '',
        celebration: data.celebration || '',
        reached: data.reached || false,
        reachedAt: data.reachedAt?.toDate?.().toISOString?.() || data.reachedAt,
      };
    });

    sendJSON(res, milestones);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to get milestones');
    if (isDev) {
      sendJSON(res, MOCK_MILESTONES);
    } else {
      sendJSON(res, { error: 'Failed to get milestones' }, 500);
    }
  }
}
