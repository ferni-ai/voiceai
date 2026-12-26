/**
 * The voiceprints of guests a person once asked Ferni to remember ("remember Sarah's
 * voice"), saved under bogle_users/hh_<uid>_<name>/voice_profile until 2026-12.
 *
 * No bogle_users/hh_... document is ever written, only its voice_profile subcollection, so
 * a query on bogle_users can't see them. A collection-group query over voice_profile by
 * document path can: paths compare segment by segment, so every guest id of the uid sorts
 * from hh_<uid>_ up to hh_<uid>` ('`' is the character after '_').
 *
 * @module services/platform/guest-voiceprint-refs
 */

import { guestVoiceprintIdPrefix } from '../voice/guest-voiceprint-ids.js';

type Db = FirebaseFirestore.Firestore;
type DocRef = FirebaseFirestore.DocumentReference;

/** Every saved guest voiceprint profile of these uids (deleting it takes its samples too) */
export async function guestVoiceprintRefs(db: Db, uids: readonly string[]): Promise<DocRef[]> {
  const snaps = await Promise.all(
    uids.map(async (uid) => {
      const prefix = guestVoiceprintIdPrefix(uid);
      return db
        .collectionGroup('voice_profile')
        .where('__name__', '>=', `bogle_users/${prefix}/voice_profile/profile`)
        .where('__name__', '<', `bogle_users/${prefix.slice(0, -1)}\`/voice_profile/profile`)
        .get();
    })
  );
  return snaps.flatMap((snap) => snap.docs.map((d) => d.ref));
}
