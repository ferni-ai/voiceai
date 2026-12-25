/**
 * Single-Owner Crisis Kernel Barrel (L3:judgment).
 *
 * Exported through `src/services/safety/index.ts`.
 *
 * @module services/safety/kernel
 */

export {
  decideTurn,
  decisionFromGateAction,
  mergeSafetyReads,
  readFromDetection,
  readTurn,
  unifiedCrisisKernelEnabled,
} from './crisis-kernel.js';
