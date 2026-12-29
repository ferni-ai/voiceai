/**
 * CRISIS_REFERRAL_COUNT (#6495, off by default): how many crisis referrals Ferni gave.
 *
 * The yearly report needs a count of crisis-line referrals. The per-call crisis_events record
 * holds a user id and skips non-members and minors, so it can't be that count. This is a plain
 * tally instead: one Firestore document per month (crisis_referral_counts/YYYY-MM, UTC), with a
 * counter per surface and line ("voice_988", "sms_911") and a total per surface. Every voice
 * crisis script names 988, so a call counts voice_988; a crisis text's reply names 988 and 911. It holds no
 * words, no user id and no session id, so everyone who got a referral is counted, member or not,
 * minor or not. A voice call adds at most once per line; each crisis text adds once.
 *
 * Counting never touches the reply: it runs after, never throws, and a failure is logged with
 * the surface and an error class only. The Firestore store (crisis_referral_counts) is set by
 * the safety index, the one module here that holds the Firestore handle.
 *
 * @module CrisisReferralCount
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'CrisisReferralCount' });

/** Where the referral was given. */
type ReferralSurface = 'voice' | 'sms';
/** The crisis lines a script names. */
type ReferralLine = '988' | '911';

/** Test seams: the flag's env, the clock and the store. */
interface CountOpts {
  env?: Env;
  now?: Date;
  store?: ReferralCountStore;
}

/** Where the counts go: one increment per field, in one month's document. */
export interface ReferralCountStore {
  add: (month: string, fields: readonly string[]) => Promise<void>;
}

const MAX_CALLS = 5000;
/** The store the app sets at start (safety index.ts); tests pass their own. */
let defaultStore: ReferralCountStore | undefined;
export const setReferralCountStore = (store: ReferralCountStore): void => {
  defaultStore = store;
};
/** "voice_988" for each call already counted, oldest first. */
const countedCalls = new Set<string>();

/** The month's document id, UTC: "2027-07". */
const referralMonth = (now: Date): string => now.toISOString().slice(0, 7);

/** The counters one referral adds to: each line, and the surface's total once. */
function referralFields(surface: ReferralSurface, lines: readonly ReferralLine[]): string[] {
  return lines.length === 0 ? [] : [...lines.map((l) => `${surface}_${l}`), `${surface}_total`];
}

/** Lines of this call not yet counted; marks them counted. A text (no call) is never deduped. */
function newLines(call: string | undefined, lines: readonly ReferralLine[]): ReferralLine[] {
  if (!call) return [...lines];
  const fresh = lines.filter((l) => !countedCalls.has(`${call}_${l}`));
  for (const l of fresh) countedCalls.add(`${call}_${l}`);
  for (const oldest of countedCalls) {
    if (countedCalls.size <= MAX_CALLS) break;
    countedCalls.delete(oldest);
  }
  return fresh;
}

/**
 * Count one crisis referral. Returns at once; the write runs after and never throws. `call` is
 * used only in memory, to count a call once per line, and is never stored.
 */
async function countCrisisReferral(
  surface: ReferralSurface,
  lines: readonly ReferralLine[],
  opts: CountOpts & { call?: string } = {}
): Promise<void> {
  try {
    if (!flagOn('CRISIS_REFERRAL_COUNT', opts.env ?? process.env)) return;
    const fields = referralFields(surface, newLines(opts.call, lines));
    if (fields.length === 0) return;
    const store = opts.store ?? defaultStore;
    if (!store) throw new Error('no referral count store');
    await store.add(referralMonth(opts.now ?? new Date()), fields);
  } catch (error) {
    // The class only: a store error could echo what it was sent.
    const errorClass = error instanceof Error ? error.constructor.name : typeof error;
    log.warn({ surface, errorClass }, 'Crisis referral not counted');
  }
}

/** A call's crisis script: every one names 988. Counted once per call. */
export const countVoiceReferral = async (
  call: string | undefined,
  opts: CountOpts = {}
): Promise<void> => countCrisisReferral('voice', ['988'], { ...opts, call });

/** A crisis text's reply (SMS_CRISIS_REPLY): it names 988 and 911. */
export const countTextReferral = async (opts: CountOpts = {}): Promise<void> =>
  countCrisisReferral('sms', ['988', '911'], opts);
