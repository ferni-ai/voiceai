/**
 * POST /api/jobs/memory-validity (?dryRun=true; nightly): transitions dated
 * dynamic_facts whose validity window has ended (`invalidAt <= now`) to past
 * (`validityState: 'past'`, `pastAt`, caller-zone `pastDateLabel`).
 *
 * Off by default (`MEMORY_VALIDITY=off`): reads and writes nothing when off.
 * Per user: checks member identity, MINOR_CARE background hold (before reading
 * profile or facts, failing closed), per-person flag, and account erasure.
 * Idempotent, bounded per run and per user, and never logs fact text or full ids.
 *
 * @module api/scheduled-jobs/memory-validity-job
 */
import type { IncomingMessage, ServerResponse } from 'http';
import type { Env } from '../../config/env-flag.js';
import { personFlagOn } from '../../config/person-flag.js';
import {
  memoryValidityOn,
  planPastTransitions,
  type PastTransition,
  type ValidityFactRecord,
} from '../../memory/dynamic/index.js';
import {
  createFirestoreFactValidityStore,
  type ValidityUserProfile,
} from '../../memory/storage/fact-validity-store.js';
import { isMemberIdentity } from '../../services/identity/member-identity.js';
import { TimeoutError, withTimeout } from '../../utils/async.js';
import { countReason, logJobRun } from '../../utils/job-run.js';
import {
  backgroundHeld,
  type BackgroundHoldReader,
} from '../../utils/minor-care-background-hold.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'memory-validity-job' });

const MAX_USERS_PER_RUN = 100;
const PER_USER_TIMEOUT_MS = 20_000;
const RUN_BUDGET_MS = 120_000;

type SkipReason =
  | 'not-member'
  | 'minor-care'
  | 'flag-off'
  | 'no-record'
  | 'erased'
  | 'unchanged'
  | 'deferred'
  | 'timeout'
  | 'error';

export interface ValidityUserOutcome {
  user: string;
  outcome: 'updated' | 'skipped';
  reason: SkipReason | 'written' | 'dry-run';
  transitioned: number;
}

export interface MemoryValidityJobResult {
  status: 'off' | 'ran';
  dryRun: boolean;
  candidates: number;
  usersUpdated: number;
  factsTransitioned: number;
  skipped: Record<string, number>;
  users: ValidityUserOutcome[];
}

export interface MemoryValidityJobDeps {
  listUsers: (limit: number) => Promise<string[]>;
  flagEnabled: (uid: string) => Promise<boolean>;
  userProfile: (uid: string) => Promise<ValidityUserProfile>;
  facts: (uid: string) => Promise<ValidityFactRecord[]>;
  markPast: (uid: string, transitions: readonly PastTransition[]) => Promise<void>;
  /** MINOR_CARE: a test's hold reader; unset, the registered reader (fails closed). */
  held?: BackgroundHoldReader;
}

export interface MemoryValidityJobOptions {
  dryRun?: boolean;
  env?: Env;
  now?: Date;
  maxUsers?: number;
  perUserTimeoutMs?: number;
  budgetMs?: number;
}

const short = (uid: string): string => uid.slice(0, 8);

async function processUser(
  deps: MemoryValidityJobDeps,
  uid: string,
  now: Date,
  dryRun: boolean,
  late: () => boolean
): Promise<Omit<ValidityUserOutcome, 'user'>> {
  const skip = (reason: SkipReason) => ({ outcome: 'skipped' as const, reason, transitioned: 0 });
  if (!isMemberIdentity(uid)) return skip('not-member');
  if (await backgroundHeld(uid, deps.held)) return skip('minor-care');
  if (!(await deps.flagEnabled(uid))) return skip('flag-off');

  const profile = await deps.userProfile(uid);
  if (!profile.exists) return skip('no-record');
  if (profile.erasing) return skip('erased');

  const facts = await deps.facts(uid);
  const transitions = planPastTransitions(facts, now, profile.timeZone);
  if (transitions.length === 0) return skip('unchanged');
  if (dryRun) return { outcome: 'updated', reason: 'dry-run', transitioned: transitions.length };
  if (late()) return skip('timeout');

  await deps.markPast(uid, transitions);
  return { outcome: 'updated', reason: 'written', transitioned: transitions.length };
}

/** `getDeps` is called only when MEMORY_VALIDITY is on: off, the run reads nothing. */
export async function runMemoryValidityJob(
  getDeps: () => Promise<MemoryValidityJobDeps>,
  opts: MemoryValidityJobOptions = {}
): Promise<MemoryValidityJobResult> {
  const { dryRun = false, env = process.env, now = new Date() } = opts;
  const maxUsers = opts.maxUsers ?? MAX_USERS_PER_RUN;
  const result: MemoryValidityJobResult = {
    status: 'off',
    dryRun,
    candidates: 0,
    usersUpdated: 0,
    factsTransitioned: 0,
    skipped: {},
    users: [],
  };
  if (!memoryValidityOn(env)) return result;

  result.status = 'ran';
  const deps = await getDeps();
  const deadline = Date.now() + (opts.budgetMs ?? RUN_BUDGET_MS);
  const uids = [...new Set(await deps.listUsers(maxUsers + 1))];
  result.candidates = uids.length;

  let started = 0;
  for (const uid of uids) {
    let out: Omit<ValidityUserOutcome, 'user'>;
    if (started >= maxUsers || Date.now() > deadline) {
      out = { outcome: 'skipped', reason: 'deferred', transitioned: 0 };
    } else {
      started++;
      let late = false;
      const work = processUser(deps, uid, now, dryRun, () => late);
      try {
        // eslint-disable-next-line no-await-in-loop -- one user at a time bounds Firestore load
        out = await withTimeout(work, opts.perUserTimeoutMs ?? PER_USER_TIMEOUT_MS);
      } catch (error) {
        late = error instanceof TimeoutError;
        if (!late) {
          log.warn(
            { userId: short(uid), error: String(error) },
            'Memory validity transition failed'
          );
        }
        out = { outcome: 'skipped', reason: late ? 'timeout' : 'error', transitioned: 0 };
      }
    }

    if (out.outcome === 'updated') {
      result.usersUpdated++;
      result.factsTransitioned += out.transitioned;
    } else {
      countReason(result.skipped, out.reason);
    }
    result.users.push({ user: short(uid), ...out });
  }

  return result;
}

async function defaultDeps(env: Env = process.env): Promise<MemoryValidityJobDeps> {
  const { getFirestoreDb } = await import('../../utils/firestore-utils.js');
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore is not available');
  const store = createFirestoreFactValidityStore(db);
  return {
    listUsers: (limit) => store.listUsers(limit),
    flagEnabled: (uid) => personFlagOn(uid, 'MEMORY_VALIDITY', env),
    userProfile: (uid) => store.userProfile(uid),
    facts: (uid) => store.facts(uid),
    markPast: (uid, transitions) => store.markPast(uid, transitions),
  };
}

export async function handleMemoryValidity(
  req: IncomingMessage,
  res: ServerResponse,
  deps?: () => Promise<MemoryValidityJobDeps>
): Promise<void> {
  const dryRun = ['true', '1'].includes(
    new URL(req.url ?? '/', 'http://x').searchParams.get('dryRun') ?? ''
  );
  try {
    // MINOR_CARE: registers the hold reader the job asks first; without it everyone is skipped
    await import('../../services/outreach/minor-care-background-read.js');
    const result = await runMemoryValidityJob(deps ?? (() => defaultDeps(process.env)), { dryRun });
    logJobRun(
      log,
      'MEMORY_VALIDITY',
      {
        considered: result.candidates,
        eligible: result.usersUpdated,
        sent: dryRun ? 0 : result.factsTransitioned,
        skippedBy: result.skipped,
      },
      { dryRun, status: result.status }
    );
    sendJson(res, 200, { success: true, job: 'memory-validity', ...result });
  } catch (error) {
    log.error({ error: String(error) }, 'Memory validity job failed');
    sendJson(res, 500, { success: false, job: 'memory-validity', error: String(error) });
  }
}
