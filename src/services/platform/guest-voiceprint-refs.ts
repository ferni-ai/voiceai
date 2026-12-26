/**
 * What was saved until 2026-12 of guests a person asked Ferni to remember ("remember
 * Sarah's voice"), all under ids hh_<uid>_<name>:
 * - the voiceprint, bogle_users/hh_<uid>_<name>/voice_profile. No bogle_users/hh_... document
 *   is ever written, only this subcollection, so a query on bogle_users can't see it; a
 *   collection-group query by document path can. Its samples are looked up on their own too,
 *   in case the profile went and a sample's delete failed.
 * - its entry in the semantic index (vectors, metadata.userId), which names the guest;
 * - the person's household, voice_households/household_<uid>, when the guest was the first one
 *   added: createHousehold made them its owner, so the sweep by the person's own uid misses it.
 *
 * Each is found on its own, not through another, so a retry after a failure still finds what
 * is left. An id alone does not always say whose guest it is: hh_a_9_lives is a's guest
 * "9 lives", or a_9's guest "lives". The household settles it (ownedByAnother), so households
 * are erased in a later tier than the rest (erase-user-record.ts).
 *
 * @module services/platform/guest-voiceprint-refs
 */

import { guestVoiceprintIdRange, isGuestVoiceprintId } from '../voice/guest-voiceprint-ids.js';

type Db = FirebaseFirestore.Firestore;
type DocRef = FirebaseFirestore.DocumentReference;
type Snap = FirebaseFirestore.DocumentSnapshot;

const householdOf = async (db: Db, uid: string): Promise<Snap> =>
  db.collection('voice_households').doc(`household_${uid}`).get();

function listsGuest(household: Snap, guestId: string): boolean {
  const members: unknown = household.get('members');
  const ids = Array.isArray(members) ? members.map((m: { userId?: unknown }) => m?.userId) : [];
  return household.get('ownerId') === guestId || ids.includes(guestId);
}

/** Every other uid the id could belong to: for a_9 and hh_a_9_x_y, a (shorter) and a_9_x */
function otherOwners(uid: string, guestId: string): string[] {
  const parts = guestId.slice('hh_'.length).split('_');
  const prefixes = parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('_'));
  return prefixes.filter((other) => other !== '' && other !== uid);
}

/**
 * Whether a guest id in uid's range is another person's guest. The household that lists the
 * guest says whose they are. When none does, the longest uid with an account has them, so
 * exactly one person's deletion takes them.
 */
async function ownedByAnother(db: Db, uid: string, own: Snap, guestId: string): Promise<boolean> {
  if (listsGuest(own, guestId)) return false;
  const found = await Promise.all(
    otherOwners(uid, guestId).map(async (other) => {
      const [account, household] = await Promise.all([
        db.collection('bogle_users').doc(other).get(),
        householdOf(db, other),
      ]);
      return listsGuest(household, guestId) || (other.length > uid.length && account.exists);
    })
  );
  return found.includes(true);
}

async function guestRefsOf(db: Db, uid: string): Promise<DocRef[]> {
  const [start, end] = guestVoiceprintIdRange(uid);
  const profilePath = (id: string): string => `bogle_users/${id}/voice_profile/profile`;
  const byPath = async (group: string, below = ''): Promise<Array<[string, DocRef]>> => {
    const snap = await db
      .collectionGroup(group)
      .where('__name__', '>=', profilePath(start) + below)
      .where('__name__', '<', profilePath(end) + below)
      .get();
    return snap.docs.map((d) => [d.ref.path.split('/')[1], d.ref]);
  };
  const byUserId = async (collection: string): Promise<Array<[string, DocRef]>> => {
    const field = 'metadata.userId';
    const query = db.collection(collection).where(field, '>=', start).where(field, '<', end);
    return (await query.get()).docs.map((d) => [String(d.get(field)), d.ref]);
  };
  const [own, ...found] = await Promise.all([
    householdOf(db, uid),
    byPath('voice_profile'),
    // Any sample id works in the bounds: the guest id before it decides the order
    byPath('samples', '/samples/any'),
    byUserId('vectors'),
    byUserId('memory_vectors'),
  ]);
  const records = found.flat();
  const ids = [...new Set(records.map(([id]) => id))];
  const others = await Promise.all(ids.map(async (id) => ownedByAnother(db, uid, own, id)));
  const mine = new Set(ids.filter((_, i) => !others[i]));
  return records.filter(([id]) => mine.has(id)).map(([, ref]) => ref);
}

/** Every record kept under a guest id of these uids (recursive deletes take the samples too) */
export async function guestRecordRefs(db: Db, uids: readonly string[]): Promise<DocRef[]> {
  return (await Promise.all(uids.map(async (uid) => guestRefsOf(db, uid)))).flat();
}

/** The households of these uids that a guest of theirs was made owner of */
export async function guestOwnedHouseholdRefs(db: Db, uids: readonly string[]): Promise<DocRef[]> {
  const households = await Promise.all(
    uids.map(async (uid) => ({ uid, household: await householdOf(db, uid) }))
  );
  return households
    .filter(({ uid, household }) => {
      const ownerId: unknown = household.get('ownerId');
      return typeof ownerId === 'string' && isGuestVoiceprintId(uid, ownerId);
    })
    .map(({ household }) => household.ref);
}
