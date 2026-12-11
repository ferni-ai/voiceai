/**
 * Zombie Task Sweep Scheduled Job (Channel Comms Wave 0 PR C0.2).
 *
 * Archives open `productivityData.tasks` untouched > 21 days or overdue > 14 days
 * into `status: 'archived_stale'` (preserving history, excluding from proactive nudges).
 *
 * @module tasks/scheduled/zombie-task-sweep-job
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'ZombieTaskSweep' });
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ZombieTaskUserDoc {
  readonly userId: string;
  readonly tasks: readonly unknown[];
}

export interface ZombieTaskSweepStore {
  fetchUsersPage: (
    limit: number,
    cursor: string | null
  ) => Promise<{
    readonly users: readonly ZombieTaskUserDoc[];
    readonly nextCursor: string | null;
  }>;
  saveUserTasks: (userId: string, updatedTasks: readonly unknown[]) => Promise<void>;
}

interface SweepCounts {
  usersScanned: number;
  usersUpdated: number;
  tasksScanned: number;
  tasksArchived: number;
  archivedOverdue: number;
  archivedUntouched: number;
  errorCount: number;
}

interface ZombieTaskSweepOptions {
  readonly store: ZombieTaskSweepStore | null;
  readonly dryRun?: boolean;
  readonly now?: Date;
  readonly untouchedDays?: number;
  readonly overdueDays?: number;
  readonly maxUsers?: number;
  readonly pageSize?: number;
}

type ZombieTaskSweepReport = Readonly<SweepCounts> & {
  readonly wasDryRun: boolean;
  readonly durationMs: number;
  readonly skippedReason?: string;
};

interface SweepParams {
  readonly now: Date;
  readonly untouchedMs: number;
  readonly overdueMs: number;
  readonly dryRun: boolean;
  readonly maxUsers: number;
  readonly pageSize: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function parseTimestampMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  if (isRecord(v) && typeof v.toMillis === 'function') {
    const ms = (v as { toMillis: () => unknown }).toMillis();
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function classifyZombieTask(
  task: Record<string, unknown>,
  nowMs: number,
  params: Pick<SweepParams, 'untouchedMs' | 'overdueMs'>
): 'overdue' | 'untouched' | null {
  if (task.status !== 'pending' && task.status !== 'in_progress') return null;
  const dueMs = parseTimestampMs(task.dueDate);
  if (dueMs !== null && nowMs - dueMs > params.overdueMs) return 'overdue';
  const updatedMs = parseTimestampMs(task.updatedAt);
  const createdMs = parseTimestampMs(task.createdAt);
  const activityMs =
    updatedMs !== null && createdMs !== null
      ? Math.max(updatedMs, createdMs)
      : (updatedMs ?? createdMs);
  return activityMs !== null && nowMs - activityMs > params.untouchedMs ? 'untouched' : null;
}

function sweepUserTasks(
  tasks: readonly unknown[],
  params: SweepParams
): {
  readonly updatedTasks: unknown[];
  readonly archivedCount: number;
  readonly archivedOverdue: number;
  readonly archivedUntouched: number;
} {
  const nowMs = params.now.getTime();
  const nowIso = params.now.toISOString();
  let archivedOverdue = 0;
  let archivedUntouched = 0;
  const updatedTasks = tasks.map((entry) => {
    if (!isRecord(entry)) return entry;
    const reason = classifyZombieTask(entry, nowMs, params);
    if (!reason) return entry;
    if (reason === 'overdue') archivedOverdue++;
    else archivedUntouched++;
    return {
      ...entry,
      status: 'archived_stale',
      archivedAt: nowIso,
      archivedReason: reason,
      updatedAt: nowIso,
    };
  });
  return {
    updatedTasks,
    archivedCount: archivedOverdue + archivedUntouched,
    archivedOverdue,
    archivedUntouched,
  };
}

const bounded = (v: number | undefined, fallback: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : fallback;

async function processPage(
  store: ZombieTaskSweepStore,
  users: readonly ZombieTaskUserDoc[],
  params: SweepParams,
  counts: SweepCounts
): Promise<void> {
  await Promise.all(
    users.map(async (user) => {
      counts.usersScanned++;
      if (user.tasks.length === 0) return;
      counts.tasksScanned += user.tasks.length;
      const res = sweepUserTasks(user.tasks, params);
      if (res.archivedCount === 0) return;
      if (!params.dryRun) {
        try {
          await store.saveUserTasks(user.userId, res.updatedTasks);
        } catch (error) {
          counts.errorCount++;
          log.warn({ error: String(error) }, 'Zombie task sweep failed to update user tasks');
          return;
        }
      }
      counts.usersUpdated++;
      counts.tasksArchived += res.archivedCount;
      counts.archivedOverdue += res.archivedOverdue;
      counts.archivedUntouched += res.archivedUntouched;
    })
  );
}

async function sweepPages(
  store: ZombieTaskSweepStore,
  params: SweepParams,
  counts: SweepCounts,
  cursor: string | null
): Promise<void> {
  const remaining = params.maxUsers - counts.usersScanned;
  if (remaining <= 0) return;
  const pageLimit = Math.min(params.pageSize, remaining);
  const page = await store.fetchUsersPage(pageLimit, cursor);
  if (page.users.length === 0) return;
  await processPage(store, page.users, params, counts);
  if (page.users.length < pageLimit || !page.nextCursor) return;
  await sweepPages(store, params, counts, page.nextCursor);
}

export async function runZombieTaskSweep(
  options: ZombieTaskSweepOptions
): Promise<ZombieTaskSweepReport> {
  const startedMs = Date.now();
  const dryRun = options.dryRun === true;
  const counts: SweepCounts = {
    usersScanned: 0,
    usersUpdated: 0,
    tasksScanned: 0,
    tasksArchived: 0,
    archivedOverdue: 0,
    archivedUntouched: 0,
    errorCount: 0,
  };
  if (!options.store) {
    const durationMs = Date.now() - startedMs;
    log.info(
      { dryRun, skippedReason: 'firestore-unavailable', durationMs },
      'Zombie task sweep skipped'
    );
    return { ...counts, wasDryRun: dryRun, durationMs, skippedReason: 'firestore-unavailable' };
  }
  const params: SweepParams = {
    now: options.now ?? new Date(),
    untouchedMs: bounded(options.untouchedDays, 21, 365) * DAY_MS,
    overdueMs: bounded(options.overdueDays, 14, 365) * DAY_MS,
    dryRun,
    maxUsers: bounded(options.maxUsers, 500, 5000),
    pageSize: bounded(options.pageSize, 100, 250),
  };
  await sweepPages(options.store, params, counts, null);
  const durationMs = Date.now() - startedMs;
  log.info({ ...counts, dryRun, durationMs }, 'Zombie task sweep completed');
  return { ...counts, wasDryRun: dryRun, durationMs };
}
