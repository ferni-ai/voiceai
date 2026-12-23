/**
 * Safety L1 Platform Adapters Barrel.
 *
 * Callers in L4/L5 import storage/model adapters from here rather than
 * coupling L3:judgment (`src/services/safety/index.ts`) to Firestore or vendor SDKs.
 *
 * @module services/safety/adapters
 */

export { recordCrisisEvent } from './firestore-crisis-store.js';
