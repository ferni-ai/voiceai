/**
 * Ids that are not one real person's own account.
 *
 * Test harnesses (voice-eval callers, e2e runs, local devices) share production
 * Firestore and look like real users, so anything that reaches real people
 * (outreach, calls, texts) must skip them: isSyntheticUserId.
 *
 * Jobs that sweep accounts (daily outreach, scheduled calls) must also skip
 * ids that name no account at all: the per-session anon: id of a caller nobody
 * recognised (eval runs over SIP land here too), the onbehalf: id of a call
 * placed for someone, and the placeholders used when there is no id. Those
 * docs pile up one per session, and no one can ever open a note sent to them:
 * isPersonAccountId.
 *
 * Production keeps no data for the harness owners in SYNTHETIC_OWNER_PREFIXES:
 * synthetic-write-guard.ts refuses their writes and
 * scripts/migrations/purge-synthetic-data.ts removes what is left. The 2026-10-18
 * audit found about 94% of bogle_users subcollection documents were theirs:
 *   voice-eval-*  scripts/voice-eval/run.sh (one new user per call)
 *   e2e-*         src/e2e/context-factory.ts, e2e/*, scripts/test-*-e2e.ts
 *   flow-test-*   src/tests/cross-persona-integration.test.ts
 *   test-*        test-user-* from the CLI, factories and seed scripts
 *   ctx-e2e-*     context-builder e2e runs
 *   device:cli-*  the ferni CLI's voice client (device_id cli-<ts>)
 * plus phone_mappings rows for +1555 numbers (there is no 555 area code).
 * anon: callers and real Firebase uids (28 alphanumerics, no hyphen) never match.
 *
 * @module utils/synthetic-user
 */

/** The production Firestore project, where synthetic owners must not be written. */
export const PROD_FIRESTORE_PROJECT = 'johnb-2025';

/**
 * Prod's database inside PROD_FIRESTORE_PROJECT. Other databases in the project
 * (ferni-dev) are not prod: harness users may write there.
 */
export const PROD_FIRESTORE_DATABASE = '(default)';

/** Whether a project + database pair is prod's data. The one place that decides. */
export function isProdFirestore(project: string, database: string): boolean {
  return project === PROD_FIRESTORE_PROJECT && database === PROD_FIRESTORE_DATABASE;
}

/** Harness owner id prefixes the write guard and the purge act on. An allowlist. */
export const SYNTHETIC_OWNER_PREFIXES = [
  'voice-eval-',
  'e2e-',
  'flow-test-',
  'test-',
  'ctx-e2e-',
  'device:cli-',
] as const;

export type SyntheticOwnerPrefix = (typeof SYNTHETIC_OWNER_PREFIXES)[number];

/** Phone numbers no person has: the +1 555 "area code" does not exist. */
export const SYNTHETIC_PHONE_PREFIX = '+1555';

/** The harness prefix an owner id starts with, or null for anyone real. */
export function syntheticOwnerPrefix(ownerId: unknown): SyntheticOwnerPrefix | null {
  if (typeof ownerId !== 'string') return null;
  return SYNTHETIC_OWNER_PREFIXES.find((p) => ownerId.startsWith(p)) ?? null;
}

export function isSyntheticPhone(phone: unknown): boolean {
  return typeof phone === 'string' && phone.startsWith(SYNTHETIC_PHONE_PREFIX);
}

const LOCAL_DEVICE_ID = /^device:(test|local-dev|debug)/;

/**
 * Prefixes of ids minted per session that never name an account. `ephemeral:` is the
 * throwaway subject of a call that keeps nothing (EPHEMERAL_CALL), erased when it ends.
 */
export const NON_ACCOUNT_PREFIXES = ['anon:', 'onbehalf:', 'ephemeral:'] as const;

/** Ids used when there is no id at all, one bucket shared by everyone (lower case). */
export const PLACEHOLDER_IDS: ReadonlySet<string> = new Set([
  'anonymous',
  'shared',
  'default',
  'unknown',
  'anon', // `ctx.userId || 'anon'`: a bare prefix-less fallback, not a minted anon:<id>
  'session',
  'gateway', // the Tier-0 tool gateway's build ctx
  'gateway-recovery',
  'undefined', // `${userId}` or String(userId) of a missing id
  'null',
  'guest', // a sign-in-less web or app caller (#2651)
]);

/**
 * Characters that change no visible letter: format characters (Cf: zero-width
 * space/joiners, BOM, soft hyphen), other default-ignorables (Hangul fillers,
 * variation selectors) and whitespace anywhere. No member id has any of them.
 */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\s]/gu;

/**
 * The id as compared, so a disguised placeholder still matches: NFKC (full-width,
 * NBSP), invisible characters and whitespace dropped, lower case. Comparison only;
 * never store or key by it.
 */
export function comparableId(userId: string): string {
  return userId.normalize('NFKC').replace(INVISIBLE, '').toLowerCase();
}

/**
 * Whether this id is one of the buckets everyone without an id falls into:
 * missing, blank, a placeholder, or a bare anon:/onbehalf: prefix with no id.
 * Narrower than namesNoAccount: an anon: or onbehalf: id with a body is minted
 * per call, so it is nobody's account and no two calls get the same one.
 */
export function isSharedPlaceholderId(userId: string | undefined | null): boolean {
  if (typeof userId !== 'string') return true;
  const id = comparableId(userId);
  return !id || PLACEHOLDER_IDS.has(id) || (NON_ACCOUNT_PREFIXES as readonly string[]).includes(id);
}

/** Whether this user id belongs to a test harness rather than a real person. */
export function isSyntheticUserId(userId: string | undefined | null): boolean {
  if (typeof userId !== 'string') return false;
  return syntheticOwnerPrefix(userId) !== null || LOCAL_DEVICE_ID.test(userId);
}

/** The non-account prefix this id starts with, if any (as given: a page cursor relies on it). */
export function nonAccountPrefixOf(userId: string): string | undefined {
  return NON_ACCOUNT_PREFIXES.find((prefix) => userId.startsWith(prefix));
}

/**
 * Whether this id names no account: missing or blank, a placeholder, or an
 * anon:/onbehalf: session id. Compared as `comparableId` gives it, so 'Anonymous',
 * ' ANON:x' or a zero-width/full-width disguise can't slip past. services/identity/member-identity.ts builds on it.
 */
export function namesNoAccount(userId: string | undefined | null): boolean {
  if (typeof userId !== 'string') return true;
  const id = comparableId(userId);
  if (!id || PLACEHOLDER_IDS.has(id)) return true;
  return nonAccountPrefixOf(id) !== undefined;
}

/** The start of the per-call device id /demo-token mints for a try-first visitor (routes/token.ts). */
export const DEMO_DEVICE_ID_PREFIX = 'demo_';

/** The user id that device id becomes (`device:demo_<ms>_<rand>`; user-identification.ts). */
const DEMO_USER_PREFIX = `device:${DEMO_DEVICE_ID_PREFIX}`;

/**
 * Whether this id is an anonymous try-first (demo) visitor's: someone who tapped "Talk to Ferni"
 * without signing in. /demo-token mints a new id for each visit, so it names nobody who could
 * export or delete it.
 *
 * PRIVACY: the visitor was told "No account needed", and nothing from the call is kept (no
 * transcript, summary, memory, knowledge graph or profile) except a minimal safety note when the
 * call had a crisis: its time, crisis flags, severity and caller turn, never words, kept
 * permanently (human-transfer/index.ts logCrisisSignal). This is the one check for that, asked
 * where the stores already decide: session/validation.ts validateUserId (the session's own
 * profile, conversation and turns), memory/storage/profile-save-guard.ts notStored (every profile
 * save), minor-care.ts memoryHeld and userHeld (every writer's hold, and every
 * createPersistenceStore), and identity/owner-write-gate.ts ownerWritesBlocked (the per-turn
 * learners, seeds and own-account tools). The call itself, crisis handling included, runs as for
 * anyone else.
 */
export function isAnonymousDemoUser(userId: string | undefined | null): boolean {
  return typeof userId === 'string' && comparableId(userId).startsWith(DEMO_USER_PREFIX);
}

/**
 * Whether this id can be one real person's own account: not a test harness,
 * not an anon: or onbehalf: session id, not a placeholder.
 */
export function isPersonAccountId(userId: string | undefined | null): boolean {
  return !namesNoAccount(userId) && !isSyntheticUserId((userId as string).trim());
}
