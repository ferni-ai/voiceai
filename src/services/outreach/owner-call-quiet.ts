/**
 * CRISIS_QUIET_HOLDS_OWNER_CALLS (off by default, #3677): a call Ferni starts to the owner's own
 * number waits out the quiet window after a crisis, as proactive sends already do. The window is
 * the safety owner's read (crisisQuietNow); this module decides which calls it applies to, for
 * every place that dials the owner: proactive calls (scheduled and at the dial), persona-voice
 * calls and conversational calls. The app's ring reads crisisQuietNow itself (voip-ring-push.ts).
 *
 * Never held: the person's own "call me" and a crisis text's "call me" (held-call.ts marks, set in
 * code), checked before any read. `askedFor` alone is not an exemption: other paths set it too,
 * and so is every reminder, whoever created it.
 *
 * Only the account's verified phone, read and different from the number dialled, proves a call is
 * not to the owner; without one (no verified phone) the call is treated as the owner's.
 *
 * Fails closed: a read that fails holds the call, including a failed Auth phone lookup, which
 * throws here instead of reading as "no phone". The error is generic and the log carries only an
 * outcome, never a reason, a level or a session.
 *
 * @module services/outreach/owner-call-quiet
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getFirebaseUserOrThrow } from '../identity/firebase-auth.js';
import { crisisQuietNow } from '../safety/index.js';
import { personaE164 } from '../voice/persona-call-refusal.js';
import { heldCall, isOwnCallMe, markedCrisisCallMe } from './held-call.js';
import { accountPhoneSources, userReach, type VerifiedPhoneSources } from './user-reach.js';

const log = createLogger({ module: 'owner-call-quiet' });

const QUIET_CALL = 'Not calling: quiet';

/**
 * The account's phone sources, with a failed Auth lookup thrown rather than read as no phone.
 * Built at call time, so loading this module never reads user-reach.js's exports.
 */
const strictSources = (): VerifiedPhoneSources => ({
  ...accountPhoneSources,
  authPhone: async (uid) => (await getFirebaseUserOrThrow(uid))?.phoneNumber ?? undefined,
});

interface OwnerCall {
  /** The account the call is for; its verified phone is the owner's number. */
  userId?: string;
  /** The number about to be dialled, in any spelling. */
  toPhone: string;
  /** The request or scheduled call, for its held-call.ts marks. */
  call?: object;
}

/** The calls a quiet window never holds. */
const quietExempt = ({ call }: OwnerCall): boolean =>
  call !== undefined && (isOwnCallMe(call) || markedCrisisCallMe(call));

/** 'Not calling: quiet' when this call to the owner must wait, else null. */
export async function ownerCallQuiet(
  owner: OwnerCall,
  env: Env = process.env
): Promise<string | null> {
  const { userId, toPhone } = owner;
  if (!flagOn('CRISIS_QUIET_HOLDS_OWNER_CALLS', env) || quietExempt(owner) || !userId) return null;
  try {
    const reach = await userReach(userId, 'voice_call', { standingOptIn: false }, strictSources());
    if (reach.phone === undefined && reach.reason === 'no_database') return unreadable();
    if (reach.phone && personaE164(reach.phone) !== personaE164(toPhone)) return null;
    if (!(await crisisQuietNow(getFirestoreDb(), userId))) return null;
    log.info({ outcome: 'owner_call_quiet' }, 'Owner call held');
    return QUIET_CALL;
  } catch {
    return unreadable();
  }
}

/** A proactive call's holds, at scheduling and again at the dial: MINOR_CARE_SHARED_HOLD, then this. */
export async function callHold(call: {
  userId: string;
  phoneNumber: string;
}): Promise<string | null> {
  if (await heldCall(call)) return 'Not calling: held';
  return ownerCallQuiet({ userId: call.userId, toPhone: call.phoneNumber, call });
}

function unreadable(): string {
  log.warn({ outcome: 'quiet_unreadable' }, 'Owner call held');
  return QUIET_CALL;
}
