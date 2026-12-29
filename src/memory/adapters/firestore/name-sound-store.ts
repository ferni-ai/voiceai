/**
 * The names a caller taught Ferni to say: bogle_users/{uid}/name_sounds, one document a name
 * (keyed by nameSoundKey). Erased with the rest of the caller's record; kept out of the dev copy
 * (scripts/devdb/copy-user.ts).
 *
 * @module memory/adapters/firestore/name-sound-store
 */
import type { Firestore } from '@google-cloud/firestore';
import { nameOf, nameSoundKey, soundsLikeOf, type NameSound } from '../../domain/name-sound.js';
import type { NameSoundStore } from '../../ports/name-sound-store.js';
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'name-sound-store' });

/** Most names read for one caller. */
const MAX_NAMES = 200;

function soundOf(data: Record<string, unknown>): NameSound[] {
  const name = typeof data.name === 'string' ? nameOf(data.name) : null;
  const soundsLike = typeof data.soundsLike === 'string' ? soundsLikeOf(data.soundsLike) : null;
  if (!name || !soundsLike) return [];
  return [{ name, soundsLike, taughtAt: String(data.taughtAt ?? '') }];
}

export function firestoreNameSoundStore(
  db: Firestore,
  cleanForFirestore: <T>(doc: T) => T
): NameSoundStore {
  const sounds = (userId: string) => db.collection(`bogle_users/${userId}/name_sounds`);
  return {
    async list(userId) {
      try {
        const snap = await sounds(userId).limit(MAX_NAMES).get();
        return snap.docs.flatMap((doc) => soundOf(doc.data()));
      } catch (error) {
        log.warn({ error: String(error) }, 'Name sounds unreadable');
        return null;
      }
    },
    async save(userId, sound) {
      await sounds(userId)
        .doc(nameSoundKey(sound.name))
        .set(cleanForFirestore({ ...sound }));
    },
  };
}
