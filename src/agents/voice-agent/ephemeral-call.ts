/**
 * A call that leaves no memory (EPHEMERAL_CALL, frontier move 73).
 *
 * When the dispatch metadata says `memory: "none"` and the flag is on, the call runs
 * under a throwaway `ephemeral:` subject instead of the caller's account, so every memory
 * read and write of the call is keyed by an id nothing else knows. When the call ends,
 * that subject is erased through the account-deletion path (eraseUserRecord), which walks
 * every store in user-stores.ts. Keying by a throwaway id, rather than checking a switch
 * in each memory writer, also covers writers added later that know nothing of this.
 *
 * Safety mode (Seth, 2026-12-29): before each erase, the crisis records the call wrote (ids,
 * enums and times, never words) move to the caller's own account when a signed dispatch
 * named one (services/platform/ephemeral-safety-records.ts), so follow-up after a crisis
 * works as on any call.
 *
 * The shutdown callbacks of a job run in parallel, so a write another callback makes as
 * the call closes can land after a first erase. The erase runs twice, then checks what
 * is left and logs store labels only, never an id or content.
 *
 * @module agents/voice-agent/ephemeral-call
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { newEphemeralId } from '../../services/identity/anonymous-session-id.js';
import {
  signedClaim,
  trustedFirebaseUid,
} from '../../services/identity/signed-dispatch-identity.js';
import { namesNoAccount } from '../../utils/synthetic-user.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'ephemeral-call' });

/** @internal Exported for tests: the prefix every throwaway subject starts with; nothing else is ever erased here. */
export const EPHEMERAL_PREFIX = 'ephemeral:';

/** Waits before the first and the second erase, so closing writes land first. */
const ERASE_WAITS_MS = [1_000, 8_000] as const;

interface ShutdownHost {
  addShutdownCallback: (callback: () => Promise<void>) => void;
}

interface EraseDeps {
  erase: (subjectId: string) => Promise<void>;
  remnants: (subjectId: string) => Promise<string[]>;
  sleep: (ms: number) => Promise<void>;
  /** Safety mode: move the call's crisis records to the owner's account; returns how many */
  keep: (subjectId: string, owner: string) => Promise<number>;
}

/** @internal Exported for tests: whether the raw dispatch metadata asks for a call that keeps nothing. */
export function asksToKeepNothing(jobMetadata: string | undefined): boolean {
  if (!jobMetadata) return false;
  try {
    const parsed: unknown = JSON.parse(jobMetadata);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as Record<string, unknown>).memory === 'none'
    );
  } catch {
    // Unreadable metadata asks for nothing; the metadata parser already logs it.
    return false;
  }
}

/** @internal Exported for tests: a throwaway subject when the call asks to keep nothing and the flag is on, else null. */
export function ephemeralSubjectFor(
  jobMetadata: string | undefined,
  env: Env = process.env
): string | null {
  if (!flagOn('EPHEMERAL_CALL', env) || !asksToKeepNothing(jobMetadata)) return null;
  return newEphemeralId();
}

/**
 * @internal Exported for tests: the account a call that keeps nothing belongs to, for safety
 * mode only (never for reads or writes during the call). Only a signed dispatch's claim
 * counts, the same claims identifyFromMetadata honours, and only an id that names an account.
 */
export function ownerOf(jobMetadata: string | undefined): string | null {
  if (!jobMetadata) return null;
  try {
    const parsed: unknown = JSON.parse(jobMetadata);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const metadata = parsed as Record<string, unknown>;
    const owner = signedClaim(metadata, ['user_id', 'userId']) ?? trustedFirebaseUid(metadata);
    return owner && !namesNoAccount(owner) ? owner : null;
  } catch {
    // Unreadable metadata names nobody; the metadata parser already logs it.
    return null;
  }
}

async function defaultDeps(): Promise<EraseDeps> {
  const { eraseUserRecord, findUserRecordRemnants } =
    await import('../../services/platform/erase-user-record.js');
  const { getAdminFirestore } = await import('../../utils/firebase-admin-app.js');
  const { moveCrisisRecordsToOwner } =
    await import('../../services/platform/ephemeral-safety-records.js');
  const { ensureFirebaseAdmin } = await import('../../services/identity/firebase-auth.js');
  return {
    keep: async (id, owner) => {
      if (!ensureFirebaseAdmin()) throw new Error('Firebase Admin is not initialized');
      return moveCrisisRecordsToOwner(getAdminFirestore(), id, owner);
    },
    erase: async (id) => eraseUserRecord(id),
    // eraseUserRecord has initialised Firebase Admin (or thrown) by the time this runs
    remnants: async (id) => findUserRecordRemnants(getAdminFirestore(), id),
    sleep: async (ms) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      }),
  };
}

/** @internal Exported for tests: erase the throwaway subject twice, then report the stores still holding it (labels only). */
export async function eraseEphemeralSubject(
  subjectId: string,
  deps: Partial<EraseDeps> = {},
  owner: string | null = null
): Promise<string[]> {
  if (!subjectId.startsWith(EPHEMERAL_PREFIX)) {
    throw new Error('Refusing to erase a subject that is not a throwaway ephemeral id');
  }
  const d =
    deps.erase && deps.remnants && deps.sleep && deps.keep
      ? (deps as EraseDeps)
      : { ...(await defaultDeps()), ...deps };
  // In order on purpose: each pass waits for closing writes, then erases what they left
  for (const wait of ERASE_WAITS_MS) {
    // eslint-disable-next-line no-await-in-loop
    await d.sleep(wait);
    // Safety mode: crisis records go to the caller's own account before anything is erased
    // eslint-disable-next-line no-await-in-loop
    const kept = owner ? await d.keep(subjectId, owner) : 0;
    if (kept > 0) log.info({ kept }, 'Ephemeral call: crisis records kept on the account');
    // eslint-disable-next-line no-await-in-loop
    await d.erase(subjectId);
  }
  const left = await d.remnants(subjectId);
  if (left.length > 0) log.warn({ stores: left }, 'Ephemeral call left records after erasure');
  else log.info({ passes: ERASE_WAITS_MS.length }, 'Ephemeral call erased');
  return left;
}

/** Register the erase to run when the job shuts down. Never throws into the shutdown. */
function eraseWhenCallEnds(host: ShutdownHost, subjectId: string, owner: string | null): void {
  host.addShutdownCallback(async () => {
    try {
      await eraseEphemeralSubject(subjectId, {}, owner);
    } catch (error) {
      log.error(
        { error: error instanceof Error ? error.name : 'unknown' },
        'Ephemeral call erasure failed'
      );
    }
  });
}

/** What identifyUser returns for a call that keeps nothing */
interface EphemeralIdentity {
  userId: string;
  identificationSource: 'ephemeral';
  userAccent: 'american';
  verified: false;
}

/**
 * Who a call that keeps nothing runs as: nobody, under a fresh throwaway subject whose
 * erase is registered on the job. Null when the flag is off, the call doesn't ask, or
 * there is no job to erase it at the end; then the call is identified as usual.
 */
export function ephemeralIdentity(
  jobMetadata: string | undefined,
  shutdown: ShutdownHost | undefined,
  env: Env = process.env
): EphemeralIdentity | null {
  const subject = shutdown ? ephemeralSubjectFor(jobMetadata, env) : null;
  if (!subject || !shutdown) return null;
  eraseWhenCallEnds(shutdown, subject, ownerOf(jobMetadata));
  log.info({}, 'Ephemeral call: nothing is kept');
  return {
    userId: subject,
    identificationSource: 'ephemeral',
    userAccent: 'american',
    verified: false,
  };
}
