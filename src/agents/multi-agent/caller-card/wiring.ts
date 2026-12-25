/**
 * The production readers behind the caller card's ports (spec §5.4.2). Existing readers only,
 * plus narrow dynamic_facts queries: the home fact (homeFactValue), what they can't have
 * (limits-stored.ts) and who is close to them (people-stored.ts).
 *
 * @module agents/multi-agent/caller-card/wiring
 */
import {
  forgetFreshReadEnabled,
  forgottenInProcess,
  forgottenTopicsOrNull,
} from '../../../memory/index.js';
import { sharedHeldStrict } from '../../../services/outreach/minor-care-shared-hold.js';
import { profileOnceLoaded } from '../../../services/session/deferred-profile.js';
import type { SessionServices } from '../../../services/types.js';
import { getUserPreferences } from '../../../tools/domains/information/preferences/index.js';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';
import { userHeld } from '../../../utils/minor-care.js';
import { firestoreRecallStore } from '../recall-firestore-store.js';
import { CARD_BUDGET_MS, within } from './load.js';
import { extractedMs, limitsStored, type StoredFact } from './limits-stored.js';
import { peopleStored } from './people-stored.js';
import { choosePlace } from './place.js';
import type { CallerCardPorts } from './ports.js';

const HOME_SOURCE_MS = 300; // each home source alone, inside the budget (minor care runs first)
/** FORGET_FRESH_READ's wait for the store itself, inside CARD_BUDGET_MS so off's answer still fits. */
const FRESH_WAIT_MS = 350;
/** What the card reads from the session: the caller's id and the profile once it has loaded. */
export type CardServices = Pick<SessionServices, 'userId' | 'userProfile'>;

/** The newest live home fact (entityName User, key home). Equality filters: no composite index. */
async function homeFactValue(userId: string): Promise<string | null> {
  const db = getFirestoreDb();
  if (!db) return null;
  const snap = await db
    .collection(`bogle_users/${userId}/dynamic_facts`)
    .where('entityName', '==', 'User')
    .where('key', '==', 'home')
    .limit(20)
    .get();
  const live = snap.docs
    .map((d) => d.data())
    .filter((f) => typeof f.value === 'string' && !f.supersededAt && !f.forgottenAt);
  return (
    (live.sort((a, b) => extractedMs(b) - extractedMs(a))[0]?.value as string | undefined) ?? null
  );
}

async function source<T>(work: Promise<T>, what: string): Promise<T | null> {
  const got = await within(work, HOME_SOURCE_MS, what);
  return typeof got === 'object' ? got.value : null;
}

/**
 * FORGET_FRESH_READ: the store itself, past the 15 s cache (#2755), when it answers within
 * FRESH_WAIT_MS; else (late or failed) the snapshot's read, started beside it, so the card is
 * never checked against less than with the flag off.
 */
async function freshOrSnapshot(userId: string): Promise<string[] | null> {
  const snapshot = Promise.resolve(firestoreRecallStore.forgotten?.(userId) ?? null);
  const fresh = await within(forgottenTopicsOrNull(userId), FRESH_WAIT_MS, 'caller card fresh');
  return (typeof fresh === 'object' ? fresh.value : null) ?? snapshot;
}

export function callerCardPorts(services: CardServices): CallerCardPorts {
  // One read of the newest facts for both sections, made only if a flag asks for it
  let newest: Promise<StoredFact[]> | undefined;
  const newestFacts = async (userId: string): Promise<StoredFact[]> =>
    (newest ??= firestoreRecallStore.facts(userId));
  return {
    async home(userId) {
      const [prefs, profile, fact] = await Promise.all([
        source(getUserPreferences(userId), 'caller card saved home'),
        source(profileOnceLoaded(services), 'caller card profile'),
        source(homeFactValue(userId), 'caller card home fact'),
      ]);
      const where = profile?.location;
      return choosePlace({
        prefs: prefs?.homeLocation?.address,
        profile: where?.city ? { value: where.city, source: where.source } : null,
        fact,
      });
    },
    cantHave: async (userId) =>
      (await source(limitsStored(userId, newestFacts), 'caller card limits')) ?? [],
    people: async (userId) =>
      (await source(peopleStored(userId, newestFacts), 'caller card people')) ?? [],
    // The reader recall's snapshot uses, plus forgets made in this process mid-call.
    async forgotten(userId) {
      const stored = forgetFreshReadEnabled()
        ? await freshOrSnapshot(userId)
        : ((await firestoreRecallStore.forgotten?.(userId)) ?? null);
      return stored && [...stored, ...forgottenInProcess(userId)];
    },
    // The account-level MINOR_CARE hold, failing closed: unreadable or late means held.
    minorCare: async (userId) =>
      userHeld(userId) || sharedHeldStrict(userId, process.env, CARD_BUDGET_MS),
  };
}
