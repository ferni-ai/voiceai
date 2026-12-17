/**
 * Firestore utilities for Superhuman services
 *
 * ARCHITECTURE NOTE:
 * This file re-exports from the canonical utils/firestore-utils.ts location.
 * All Firestore utilities should be imported from there directly.
 * This re-export exists for backward compatibility.
 *
 * @deprecated Import from '../../utils/firestore-utils.js' instead
 */

// Re-export everything from the canonical location
export {
  // Data cleaning
  cleanForFirestore,
  removeUndefined,
  deepRemoveUndefined,
  // DB instance management
  getFirestoreDb,
  recordDegradation,
  getFirestoreHealth,
  resetFirestoreInstance,
} from '../../utils/firestore-utils.js';
