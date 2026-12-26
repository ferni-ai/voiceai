/**
 * What was saved until 2026-12 of guests a person asked Ferni to remember ("remember
 * Sarah's voice"), all under ids hh_<uid>_<name>:
 * - the voiceprint, bogle_users/hh_<uid>_<name>/voice_profile. No bogle_users/hh_... document
 *   is ever written, only this subcollection, so a query on bogle_users can't see it; a
 *   collection-group query by document path can. Its samples are looked up on their own too,
 *   in case the profile went and a sample's delete failed.
 * - its entry in the semantic index (vectors, metadata.userId), which names the guest;
 * - the person's household, when the guest was the first one added: createHousehold made
 *   them its owner, so the sweep by the person's own uid misses it.
 *
 * Each is found by its own id range, not through another, so a retry after a failure still
 * finds what is left.
 *
 * @module services/platform/guest-voiceprint-refs
 */

import { guestVoiceprintIdRange } from '../voice/guest-voiceprint-ids.js';

type Db = FirebaseFirestore.Firestore;
type DocRef = FirebaseFirestore.DocumentReference;

/** Every record kept under a guest id of these uids (recursive deletes take the samples too) */
export async function guestRecordRefs(db: Db, uids: readonly string[]): Promise<DocRef[]> {
  const snaps = await Promise.all(
    uids.flatMap((uid) => {
      const [start, end] = guestVoiceprintIdRange(uid);
      const profilePath = (id: string): string => `bogle_users/${id}/voice_profile/profile`;
      const byPath = (group: string, below = ''): FirebaseFirestore.Query =>
        db
          .collectionGroup(group)
          .where('__name__', '>=', profilePath(start) + below)
          .where('__name__', '<', profilePath(end) + below);
      const byField = (collection: string, field: string): FirebaseFirestore.Query =>
        db.collection(collection).where(field, '>=', start).where(field, '<', end);
      return [
        byPath('voice_profile'),
        // Any sample id works in the bounds: the guest id before it decides the order
        byPath('samples', '/samples/any'),
        byField('vectors', 'metadata.userId'),
        byField('memory_vectors', 'metadata.userId'),
        byField('voice_households', 'ownerId'),
      ].map(async (query) => query.get());
    })
  );
  return snaps.flatMap((snap) => snap.docs.map((d) => d.ref));
}
