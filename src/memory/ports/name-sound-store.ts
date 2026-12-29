/**
 * The names a caller taught Ferni to say their way (SAY_NAMES_RIGHT). The Firestore adapter is
 * memory/adapters/firestore/name-sound-store.ts.
 *
 * @module memory/ports/name-sound-store
 */
import type { NameSound } from '../domain/name-sound.js';

export interface NameSoundStore {
  /** Every name this caller taught; null when they can't be read. */
  list(userId: string): Promise<NameSound[] | null>;
  /** Saves one, replacing what was kept for the same name. */
  save(userId: string, sound: NameSound): Promise<void>;
}
