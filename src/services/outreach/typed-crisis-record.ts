/**
 * CRISIS_TYPED_RECORD: a text or email that got the crisis reply keeps the crisis record a call's
 * crisis keeps, so a later call and the gentler replies after a crisis know of it (#6563).
 *
 * The record is the call's own shape (gateCrisisSignals, logCrisisSignal): flags, a severity and
 * a time, never the caller's words. A caller held under 18 keeps only a quiet time, as on a call.
 * The crisis reply is already decided before this runs: nothing here can hold it back. Never
 * throws; the wait is bounded, and this process holds the quiet until the record is stored.
 *
 * @module services/outreach/typed-crisis-record
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  CRISIS_QUIET_DAYS,
  gateCrisisSignals,
  holdQuietHere,
  releaseQuietHere,
} from '../human-transfer/crisis-signals.js';
import { isMemberIdentity } from '../identity/member-identity.js';

const log = createLogger({ module: 'typed-crisis-record' });

const DAY_MS = 24 * 3600_000;
/** A text's reply is sent once this returns: past this, the write goes on without it. */
const WAIT_MS = 1_000;

type TypedChannel = 'sms' | 'email';

interface TypedCrisisStore {
  /** The account whose verified phone sent a text, or null. */
  accountOf: (phone: string) => Promise<string | null>;
  /** Held under 18: a record that can't be read counts as held. */
  held: (userId: string, phone: string | undefined) => Promise<boolean>;
  /** The wordless crisis record; true once stored. */
  keepRecord: (userId: string) => Promise<boolean>;
  /** Only a quiet time, for a held caller. */
  keepQuietTime: (userId: string, until: number) => Promise<void>;
}

const firestoreStore: TypedCrisisStore = {
  accountOf: async (phone) => {
    const { findAccountByVerifiedPhone } = await import('./webhooks/sms-sender-account.js');
    return findAccountByVerifiedPhone(phone);
  },
  held: async (userId, phone) => {
    const { heldSenderStrict } = await import('./checkin-replies.js');
    return heldSenderStrict(userId, phone);
  },
  keepRecord: async (userId) => {
    const { logCrisisSignal } = await import('../human-transfer/index.js');
    return logCrisisSignal(userId, gateCrisisSignals('script'));
  },
  keepQuietTime: async (userId, until) => {
    const { recordQuietHold } = await import('./minor-care-shared-hold.js');
    await recordQuietHold(userId, until);
  },
};

async function keep(
  who: { userId: string; held: boolean; channel: TypedChannel },
  store: TypedCrisisStore,
  now: number
): Promise<boolean> {
  const until = now + CRISIS_QUIET_DAYS * DAY_MS;
  if (who.held) {
    await store.keepQuietTime(who.userId, until);
    return true;
  }
  holdQuietHere(who.userId, until);
  const stored = await store.keepRecord(who.userId);
  if (stored) releaseQuietHere(who.userId);
  else log.error({ channel: who.channel }, 'Typed crisis record not stored: held in this process');
  return stored;
}

/** Bounded and never rejects: true once kept, false when off, not a member, failed or late. */
async function within(work: Promise<boolean>, channel: TypedChannel): Promise<boolean> {
  const kept = work.catch((error: unknown) => {
    log.error({ channel, ...errorFields(error) }, 'Typed crisis record failed');
    return false;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), WAIT_MS);
  });
  const result = await Promise.race([kept, late]);
  clearTimeout(timer);
  return result;
}

/** A member's email got the crisis reply. `held`: the caller is held under 18. */
export async function recordEmailCrisis(
  userId: string,
  held: boolean,
  env: Env = process.env,
  stores: Partial<TypedCrisisStore> = {},
  now = Date.now()
): Promise<boolean> {
  if (!flagOn('CRISIS_TYPED_RECORD', env) || !isMemberIdentity(userId)) {
    return false;
  }
  const store = { ...firestoreStore, ...stores };
  return within(keep({ userId, held, channel: 'email' }, store, now), 'email');
}

/** A text from `phone` got the crisis reply, from the route's screen or the reply's own read. */
export async function recordTextCrisis(
  phone: string,
  env: Env = process.env,
  stores: Partial<TypedCrisisStore> = {},
  now = Date.now()
): Promise<boolean> {
  if (!flagOn('CRISIS_TYPED_RECORD', env) || !phone) return false;
  const store = { ...firestoreStore, ...stores };
  const work = (async (): Promise<boolean> => {
    const userId = await store.accountOf(phone);
    if (!userId || !isMemberIdentity(userId)) return false;
    const held = await store.held(userId, phone);
    return keep({ userId, held, channel: 'sms' }, store, now);
  })();
  return within(work, 'sms');
}
