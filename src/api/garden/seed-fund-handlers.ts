/**
 * Garden Seed Fund Status, User Garden & One-Time Contribution Handlers
 *
 * Handles GET /api/garden/status, GET /api/garden/user, and POST /api/garden/plant.
 *
 * @module api/garden/seed-fund-handlers
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { claimedUserFor, type VerifiedCaller } from '../acting-user.js';
import { parseBody, sendError, sendJSON } from '../helpers.js';
import {
  calculateGardenerStatus,
  calculateGardenHealth,
  type GardenStatus,
  type PlantSeedRequest,
  type PlantSeedResponse,
  type UserGarden,
} from '../../types/seed-fund.types.js';
import { createPaymentIntent, isStripeConfigured } from '../../services/stripe-payments.js';
import { gardenLog, getCurrentMonthKey, getGardenFirestore, MONTHLY_GOAL } from './garden-db.js';

/**
 * GET /api/garden/status
 * Get current fund status (public, no auth required)
 *
 * Returns a fallback status if Firestore is unavailable (graceful degradation)
 */
export async function handleGetStatus(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const db = getGardenFirestore();

    if (!db) {
      gardenLog.warn('Firestore unavailable - returning garden fallback');
      const fallbackStatus: GardenStatus = {
        monthlyGoal: MONTHLY_GOAL,
        currentMonth: 0,
        percentFunded: 0,
        health: 'needs-water',
        gardenersThisMonth: 0,
        seedsThisMonth: 0,
        monthlyGardeners: 0,
        lastUpdated: new Date().toISOString(),
      };
      sendJSON(res, fallbackStatus);
      return;
    }

    const monthKey = getCurrentMonthKey(new Date());
    const statsRef = db.collection('garden_stats').doc(monthKey);
    const statsDoc = await statsRef.get();

    let currentMonth = 0;
    let gardenersThisMonth = 0;
    let seedsThisMonth = 0;
    let monthlyGardeners = 0;

    if (statsDoc.exists) {
      const data = statsDoc.data();
      currentMonth = data?.totalAmount || 0;
      gardenersThisMonth = data?.uniqueContributors || 0;
      seedsThisMonth = data?.totalSeeds || 0;
      monthlyGardeners = data?.monthlySubscribers || 0;
    }

    const percentFunded = Math.round((currentMonth / MONTHLY_GOAL) * 100);
    const health = calculateGardenHealth(percentFunded);

    const status: GardenStatus = {
      monthlyGoal: MONTHLY_GOAL,
      currentMonth,
      percentFunded,
      health,
      gardenersThisMonth,
      seedsThisMonth,
      monthlyGardeners,
      lastUpdated: new Date().toISOString(),
    };

    sendJSON(res, status);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to get garden status');
    const fallbackStatus: GardenStatus = {
      monthlyGoal: MONTHLY_GOAL,
      currentMonth: 0,
      percentFunded: 0,
      health: 'needs-water',
      gardenersThisMonth: 0,
      seedsThisMonth: 0,
      monthlyGardeners: 0,
      lastUpdated: new Date().toISOString(),
    };
    sendJSON(res, fallbackStatus);
  }
}

/**
 * GET /api/garden/user
 * Get authenticated user's garden (contribution history)
 */
export async function handleGetUserGarden(
  _req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<void> {
  try {
    const db = getGardenFirestore();
    if (!db) {
      sendError(res, 'Database not available', 503);
      return;
    }

    const userRef = db.collection('user_gardens').doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      const emptyGarden: UserGarden = {
        userId,
        totalSeeds: 0,
        status: 'seedling',
        isMonthlyGardener: false,
        seedsThisMonth: 0,
      };
      sendJSON(res, emptyGarden);
      return;
    }

    const data = userDoc.data()!;
    const status = calculateGardenerStatus(data.totalSeeds, data.monthlyAmount);

    const garden: UserGarden = {
      userId,
      totalSeeds: data.totalSeeds || 0,
      status,
      isMonthlyGardener: data.isMonthlyGardener || false,
      monthlyAmount: data.monthlyAmount,
      stripeCustomerId: data.stripeCustomerId,
      firstSeedDate: data.firstSeedDate?.toDate?.()?.toISOString(),
      lastSeedDate: data.lastSeedDate?.toDate?.()?.toISOString(),
      seedsThisMonth: data.seedsThisMonth || 0,
    };

    sendJSON(res, garden);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to get user garden');
    sendError(res, 'Failed to get user garden');
  }
}

/** POST /api/garden/plant, as the verified caller (401 without; acting-user.ts 403s others). */
export async function handlePlantSeed(
  req: IncomingMessage,
  res: ServerResponse,
  caller: VerifiedCaller | null
): Promise<void> {
  try {
    const { amount, userId: claimed } = await parseBody<PlantSeedRequest & { userId?: unknown }>(
      req
    );
    const userId = claimedUserFor(caller ?? { userId: '', isAdmin: false }, claimed, res);
    if (!userId) return;

    if (!amount || amount < 1) {
      sendError(res, 'Amount must be at least $1', 400);
      return;
    }

    if (!isStripeConfigured()) {
      // 503, like /api/subscription/checkout: the web says "not set up", not "try again".
      gardenLog.warn({ userId }, 'Stripe not configured for seed payment');
      const response: PlantSeedResponse = {
        success: false,
        error: 'Payment system not configured',
      };
      sendJSON(res, response, 503);
      return;
    }

    const paymentResult = await createPaymentIntent({
      userId,
      amountCents: amount * 100,
      type: 'ferni_fund',
      description: `Seed Fund contribution: $${amount}`,
      metadata: {
        garden_type: 'one_time',
        seed_count: String(amount),
      },
    });

    if (!paymentResult) {
      gardenLog.error({ userId, amount }, 'Failed to create payment intent');
      const response: PlantSeedResponse = {
        success: false,
        error: 'Failed to create payment',
      };
      sendJSON(res, response);
      return;
    }

    gardenLog.info(
      { userId, amount, paymentIntentId: paymentResult.paymentIntentId },
      'Plant seed payment intent created'
    );

    const response: PlantSeedResponse = {
      success: true,
      clientSecret: paymentResult.clientSecret,
      paymentIntentId: paymentResult.paymentIntentId,
    };

    sendJSON(res, response);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to create seed payment');
    sendError(res, 'Failed to create payment');
  }
}
