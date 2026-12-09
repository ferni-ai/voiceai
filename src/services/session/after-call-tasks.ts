/**
 * Work that runs once a call has ended and its summary is saved: extracting
 * what the caller said about their life, updating a model of the person, and
 * so on. Modules in higher layers register a task; endSession starts them all.
 *
 * Why a registry, and why fire-and-forget: endSession runs inside the 10 s
 * session-cleanup race (cleanup-handler.ts SESSION_CLEANUP_TIMEOUT_MS) and the
 * summary LLM call already spends part of it. Awaiting several more seconds of
 * LLM work there would let the timeout win and skip the steps after it. So
 * runAfterCallTasks starts every task and returns at once; each task has its
 * own timeout, and its errors are logged, never thrown. A process waits for
 * pendingAfterCallTasks() to reach 0 before it exits, so the work isn't killed
 * mid-flight: a per-call job process (job-child.ts) and the worker's own
 * shutdown (gce/drain-memory-work.ts).
 *
 * @module services/session/after-call-tasks
 */
import { callerTimeZoneFor } from '../../utils/caller-time-zone.js';
import { postCallCrisisHeld } from '../../utils/crisis-memory-hold.js';
import { careHolds, heldReadsSettled, userHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import { noteSessionEnded } from '../../utils/write-hold.js';

const log = createLogger({ module: 'after-call-tasks' });

export interface AfterCallTurn {
  role: string;
  content: string;
}

export interface AfterCallContext {
  userId: string;
  sessionId: string;
  personaId?: string;
  turns: readonly AfterCallTurn[];
  /** The saved call summary (ConversationSummary), when there was one. */
  summary?: unknown;
  /** When the call started. */
  startedAt: Date;
  /** The caller's IANA timezone, when known. */
  timezone?: string;
}

export type AfterCallTask = (ctx: AfterCallContext) => Promise<void>;

interface Registered {
  task: AfterCallTask;
  timeoutMs: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const tasks = new Map<string, Registered>();
const inFlight = new Set<Promise<void>>();

/** Adds (or replaces) a named task. Registering the same name twice keeps one. */
export function registerAfterCallTask(
  name: string,
  task: AfterCallTask,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: { timeoutMs?: number } = {}
): void {
  tasks.set(name, { task, timeoutMs });
}

export function registeredAfterCallTasks(): string[] {
  return [...tasks.keys()];
}

/** For tests: forgets registered tasks and stops counting ones still running. */
export function clearAfterCallTasks(): void {
  tasks.clear();
  inFlight.clear();
}

/** Tasks started and not yet settled (finished, failed or timed out). */
export function pendingAfterCallTasks(): number {
  return inFlight.size;
}

/**
 * Track standalone post-call async work (such as life-ledger flush on Close) so
 * pendingAfterCallTasks() and drainAfterCallTasks() wait for it before process exit (#4846).
 */
export function trackAfterCallWork(name: string, work: Promise<unknown>, sessionId?: string): void {
  const settled = work.then(
    () => undefined,
    (error: unknown) => {
      const errorKind = error instanceof Error ? error.name : typeof error;
      log.warn({ task: name, sessionId, errorKind }, 'Tracked after-call work failed');
    }
  );
  inFlight.add(settled);
  void settled.finally(() => inFlight.delete(settled));
}

async function runOne(
  name: string,
  { task, timeoutMs }: Registered,
  ctx: AfterCallContext
): Promise<void> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  try {
    const outcome = await Promise.race([task(ctx).then(() => 'done' as const), timeout]);
    if (outcome === 'timeout') {
      log.warn({ task: name, sessionId: ctx.sessionId, timeoutMs }, 'After-call task timed out');
    } else {
      log.info(
        { task: name, sessionId: ctx.sessionId, ms: Date.now() - started },
        'After-call task done'
      );
    }
  } catch (error) {
    log.warn(
      { task: name, sessionId: ctx.sessionId, error: String(error) },
      'After-call task failed'
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Starts every registered task for this call and returns without waiting. A read of the last
 * turn still running (SEXUAL_TOPIC_BOUNDARY, crisis) is waited for first, as a pending task.
 */
export function runAfterCallTasks(ctx: AfterCallContext): void {
  // A crisis call's owner stays held for its grace (write-hold.ts). It must never stop the tasks.
  try {
    noteSessionEnded(ctx.sessionId, ctx.userId);
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    log.warn({ errorKind: kind }, 'Write-hold call end not noted');
  }
  const reading = heldReadsSettled(ctx.sessionId);
  if (!reading) return startAfterCallTasks(ctx);
  const askedAt = Date.now();
  const p = reading.then(() => startAfterCallTasks(ctx, Date.now() - askedAt));
  inFlight.add(p);
  void p.finally(() => inFlight.delete(p));
}

/**
 * Logs "After-call tasks started" with `afterReadMs` when they waited for the last turn's read
 * (the late start a worker's shutdown must still wait for; drainAfterCallTasks), so it shows.
 */
function startAfterCallTasks(ctx: AfterCallContext, afterReadMs?: number): void {
  const late = afterReadMs !== undefined ? { afterReadMs } : {};
  // MINOR_CARE=on: nothing about a caller under 18 (not a verified owner) is extracted or kept;
  // SEXUAL_TOPIC_BOUNDARY=on: nor from a call held for a sexual topic; nor after a crisis read
  // (CRISIS_POST_CALL_CONFIRM=on allows benign eased/released lone reads to keep post-call tasks).
  // A caller held on another call (userHeld) is held here too.
  if (careHolds(ctx.sessionId) || postCallCrisisHeld(ctx.sessionId) || userHeld(ctx.userId)) {
    log.info({ sessionId: ctx.sessionId, skipped: tasks.size, ...late }, 'After-call tasks held');
    return;
  }
  log.info({ sessionId: ctx.sessionId, tasks: tasks.size, ...late }, 'After-call tasks started');
  for (const [name, reg] of tasks) {
    const p = runOne(name, reg, ctx);
    inFlight.add(p);
    void p.finally(() => inFlight.delete(p));
  }
}

/**
 * Resolves when every task has settled, or after maxMs; returns how many were left. Tasks
 * that start while it waits count too: a call held for a sexual-topic read starts its tasks
 * only when the read ends (runAfterCallTasks), so one wait on the tasks running at the start
 * returned with those still to run.
 */
export async function drainAfterCallTasks(maxMs: number): Promise<number> {
  if (inFlight.size === 0) return 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timeUp = false;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      timeUp = true;
      resolve();
    }, maxMs);
  });
  while (inFlight.size > 0 && !timeUp) {
    // eslint-disable-next-line no-await-in-loop -- each pass waits on the tasks running now
    await Promise.race([Promise.allSettled([...inFlight]), deadline]);
  }
  clearTimeout(timer);
  return inFlight.size;
}

/**
 * endSession's one-line entry: builds the context from what it has in scope
 * (session-manager.ts is over the 500-line ratchet, so the call must stay one
 * line).
 */
export function runAfterCall(
  userId: string,
  sessionId: string,
  turns: readonly AfterCallTurn[],
  summary: unknown,
  tracker: { getDurationSeconds: () => number }
): void {
  runAfterCallTasks({
    userId,
    sessionId,
    turns,
    summary,
    startedAt: new Date(Date.now() - tracker.getDurationSeconds() * 1000),
    // The zone the call settled (phone-parity.ts): never the raw profile's, which
    // belongs to a sponsor on a call placed for someone, or to an unverified caller's account.
    timezone: callerTimeZoneFor(sessionId),
  });
}
