/**
 * Garden API Shared Configuration & Firestore Access
 *
 * Holds the monthly Seed Fund goal, current month key helper, and lazy
 * Firestore accessor shared across the garden route handler modules.
 *
 * @module api/garden/garden-db
 */

import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';
import { createLogger } from '../../utils/safe-logger.js';

export const gardenLog = createLogger({ module: 'GardenAPI' });

/**
 * Monthly goal in dollars - what we need to keep Ferni free
 * Update this based on actual infrastructure costs
 */
export const MONTHLY_GOAL = 3500;

/**
 * Get the month key for aggregation (YYYY-MM)
 */
export function getCurrentMonthKey(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

let firestoreInstance: Firestore | null = null;
let initAttempted = false;

/**
 * Get Firestore instance with lazy initialization.
 * Returns null if Firebase is not available.
 */
export function getGardenFirestore(): Firestore | null {
  if (firestoreInstance) {
    return firestoreInstance;
  }

  if (initAttempted) {
    return null;
  }
  initAttempted = true;

  try {
    firestoreInstance = getAdminFirestore();
    return firestoreInstance;
  } catch (error) {
    gardenLog.warn({ error }, 'Firebase not available for garden routes');
    return null;
  }
}
