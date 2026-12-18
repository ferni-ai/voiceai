/**
 * Scheduled tasks context barrel (L3 public entry for L4/L5 callers).
 *
 * @module tasks/scheduled
 */

export {
  runZombieTaskSweep,
  type ZombieTaskSweepStore,
  type ZombieTaskUserDoc,
} from './zombie-task-sweep-job.js';
