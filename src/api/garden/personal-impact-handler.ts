/**
 * Personal Impact Route Handler
 *
 * Handles GET /api/garden/personal-impact/:userId.
 *
 * @module api/garden/personal-impact-handler
 */

import type { ServerResponse } from 'http';
import { sendError, sendJSON } from '../helpers.js';
import type { PersonalImpactData } from './founders-mock-data.js';
import { gardenLog, getGardenFirestore } from './garden-db.js';

/** GET /api/garden/personal-impact/:userId */
export async function handlePersonalImpact(res: ServerResponse, userId: string): Promise<void> {
  try {
    const db = getGardenFirestore();

    const defaultImpact: PersonalImpactData = {
      userId,
      memberSince: '',
      totalContributed: 0,
      conversationsEnabled: 0,
      percentileRank: 100,
      streak: 0,
      badges: [],
      impact: {
        conversationsThisMonth: 0,
        familiesHelped: 0,
        featuresYouUnlocked: [],
      },
    };

    if (!db) {
      sendJSON(res, defaultImpact);
      return;
    }

    const userGardenDoc = await db.collection('user_gardens').doc(userId).get();
    if (!userGardenDoc.exists) {
      sendJSON(res, defaultImpact);
      return;
    }

    const gardenData = userGardenDoc.data()!;
    const impactDoc = await db.collection('founder_impact').doc(userId).get();
    const impactData = impactDoc.exists ? impactDoc.data()! : {};

    const badgesSnap = await db
      .collection('user_gardens')
      .doc(userId)
      .collection('badges')
      .orderBy('earnedAt', 'desc')
      .get();

    const badges = badgesSnap.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        name: data.name || '',
        description: data.description || '',
        earnedAt: data.earnedAt?.toDate?.().toISOString?.() || data.earnedAt || '',
        icon: data.icon || 'star',
      };
    });

    const personalImpact: PersonalImpactData = {
      userId,
      memberSince:
        gardenData.firstSeedDate?.toDate?.().toISOString?.() || gardenData.firstSeedDate || '',
      totalContributed: gardenData.totalSeeds || 0,
      conversationsEnabled: impactData.conversationsEnabled || 0,
      percentileRank: impactData.percentileRank ?? 100,
      streak: gardenData.monthlyStreak || 0,
      badges,
      impact: {
        conversationsThisMonth: impactData.conversationsThisMonth || 0,
        familiesHelped: impactData.familiesHelped || 0,
        featuresYouUnlocked: impactData.featuresYouUnlocked || [],
      },
    };

    sendJSON(res, personalImpact);
  } catch (error) {
    gardenLog.error({ error: String(error), userId }, 'Failed to get personal impact');
    sendError(res, 'Failed to get personal impact', 500);
  }
}
